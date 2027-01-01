package e2e

import (
	"bufio"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/rtrtarun/taskify/tests/conformance"
	"github.com/rtrtarun/taskify/tests/mockllm"
)

// TestDependencyFixtures runs the conformance fixtures for dependency links
// (contract/fixtures/dependencies) against the assembled server and
// PostgreSQL, so CI runs them on each change (milestones F4).
func TestDependencyFixtures(t *testing.T) {
	h := start(t)
	fixtures, err := conformance.LoadFixtures("../../contract/fixtures")
	if err != nil {
		t.Fatal(err)
	}
	runner, err := conformance.NewRunner(conformance.Config{TargetURL: h.url, JWTSecret: jwtSecret, WebhookSecret: webhookSecret},
		h.mock, mockllm.New())
	if err != nil {
		t.Fatal(err)
	}
	ran := 0
	for _, f := range fixtures {
		if !strings.HasPrefix(f.Name, "dependencies/") {
			continue
		}
		ran++
		t.Run(f.Name, func(t *testing.T) { runner.Run(t, f) })
	}
	if ran < 4 {
		t.Errorf("ran %d dependency fixtures, want at least 4", ran)
	}
}

type liveEvent struct {
	name string
	data map[string]any
	at   time.Time
}

// liveStream reads GET /api/v1/events as user, with the given session.
type liveStream struct {
	events chan liveEvent
	closed chan struct{}
}

func (h *harness) openLive(user, session string) *liveStream {
	h.t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	h.t.Cleanup(cancel)
	req, _ := http.NewRequestWithContext(ctx, http.MethodGet, h.url+"/api/v1/events?session="+session, nil)
	req.Header.Set("Authorization", "Bearer "+h.token(user, "member"))
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		h.t.Fatal(err)
	}
	if resp.StatusCode != 200 || resp.Header.Get("Content-Type") != "text/event-stream" {
		_ = resp.Body.Close()
		h.t.Fatalf("events: %d %s", resp.StatusCode, resp.Header.Get("Content-Type"))
	}
	s := &liveStream{events: make(chan liveEvent, 256), closed: make(chan struct{})}
	go s.read(resp)
	if ev := s.wait(h.t, "ready", nil, 5*time.Second); ev.data["session"] != session {
		h.t.Fatalf("ready = %v", ev.data)
	}
	return s
}

// read parses the stream until it ends, then closes the body.
func (s *liveStream) read(resp *http.Response) {
	defer close(s.closed)
	defer func() { _ = resp.Body.Close() }()
	sc := bufio.NewScanner(resp.Body)
	var name string
	for sc.Scan() {
		line := sc.Text()
		switch {
		case strings.HasPrefix(line, "event: "):
			name = strings.TrimPrefix(line, "event: ")
		case strings.HasPrefix(line, "data: "):
			ev := liveEvent{name: name, at: time.Now()}
			_ = json.Unmarshal([]byte(strings.TrimPrefix(line, "data: ")), &ev.data)
			s.events <- ev
		}
	}
}

// wait returns the first event named name for which match is true, skipping
// others.
func (s *liveStream) wait(t *testing.T, name string, match func(map[string]any) bool, within time.Duration) liveEvent {
	t.Helper()
	deadline := time.After(within)
	for {
		select {
		case ev := <-s.events:
			if ev.name == name && (match == nil || match(ev.data)) {
				return ev
			}
		case <-s.closed:
			t.Fatalf("the stream ended while waiting for %s", name)
		case <-deadline:
			t.Fatalf("no %s event within %s", name, within)
		}
	}
}

func about(id string) func(map[string]any) bool {
	return func(d map[string]any) bool { return d["id"] == id }
}

// TestLiveEvents: a change one person makes reaches another person's stream
// in under a second, through PostgreSQL NOTIFY (milestones F7).
func TestLiveEvents(t *testing.T) {
	h := start(t)
	if status, _ := h.call("POST", "/api/v1/workspaces", "usr_admin", "admin", map[string]any{"id": "ws_live", "name": "Live"}, nil); status != 201 {
		t.Fatalf("workspace: %d", status)
	}
	carol := h.openLive("usr_carol", "carol-tab")

	create := func(title string) string {
		t.Helper()
		status, task := h.call("POST", "/api/v1/tasks", "usr_bob", "member", map[string]any{"workspace_id": "ws_live", "title": title}, nil)
		if status != 201 {
			t.Fatalf("create: %d %v", status, task)
		}
		return task["id"].(string)
	}

	// The listener may still be connecting: wait for the first notice with
	// a long timeout, then hold every later one to a second.
	var first string
	for i := 0; ; i++ {
		first = create(fmt.Sprintf("Warm-up %d", i))
		var ok bool
		select {
		case ev := <-carol.events:
			ok = ev.name == "task.changed"
		case <-time.After(time.Second):
		}
		if ok {
			break
		}
		if i == 10 {
			t.Fatal("no task.changed after 10 tries")
		}
	}

	const limit = time.Second
	sent := time.Now()
	status, task := h.call("PATCH", "/api/v1/tasks/"+first, "usr_bob", "member", map[string]any{"version": 1, "title": "Renamed"}, nil)
	if status != 200 {
		t.Fatalf("patch: %d %v", status, task)
	}
	ev := carol.wait(t, "task.changed", about(first), limit)
	if ev.data["version"] != 2.0 || ev.data["deleted"] != false {
		t.Errorf("task.changed = %v", ev.data)
	}
	t.Logf("a change reached another person's stream in %s", ev.at.Sub(sent))

	// A comment and a dependency link are task changes too.
	if status, _ := h.call("POST", "/api/v1/tasks/"+first+"/comments", "usr_bob", "member", map[string]any{"body": "Looks good"}, nil); status != 201 {
		t.Fatalf("comment: %d", status)
	}
	carol.wait(t, "task.changed", about(first), limit)
	upstream := create("Upstream")
	carol.wait(t, "task.changed", about(upstream), limit)
	if status, _ := h.call("POST", "/api/v1/tasks/"+first+"/dependencies", "usr_bob", "member", map[string]any{"depends_on": upstream, "version": 2}, nil); status != 200 {
		t.Fatalf("link: %d", status)
	}
	carol.wait(t, "task.changed", about(first), limit)

	// Another tenant hears nothing; a deletion says so.
	if status, _ := h.call("DELETE", "/api/v1/tasks/"+upstream+"?permanent=true", "usr_admin", "admin", nil, nil); status != 204 {
		t.Fatalf("delete: %d", status)
	}
	if ev := carol.wait(t, "task.changed", func(d map[string]any) bool { return d["id"] == upstream && d["deleted"] == true }, limit); ev.data["deleted"] != true {
		t.Errorf("deletion = %v", ev.data)
	}

	// One stream for each session: a new stream closes the old one.
	again := h.openLive("usr_carol", "carol-tab")
	if ev := carol.wait(t, "closed", nil, limit); ev.data["reason"] != "replaced" {
		t.Errorf("closed = %v", ev.data)
	}
	select {
	case <-carol.closed:
	case <-time.After(2 * time.Second):
		t.Error("the replaced stream is still open")
	}
	create("After the replacement")
	again.wait(t, "task.changed", nil, limit)
}
