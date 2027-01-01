package api

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/rtrtarun/taskify/internal/live"
)

// The event stream (milestones F7).

type sseEvent struct {
	name, data string
}

// stream is an open GET /api/v1/events on a real server.
type stream struct {
	t      *testing.T
	status int
	header http.Header
	lines  chan string
	cancel context.CancelFunc
	raw    strings.Builder
}

func (e *env) liveServer(writeTimeout time.Duration) *httptest.Server {
	e.t.Helper()
	srv := httptest.NewUnstartedServer(e.handler)
	srv.Config.WriteTimeout = writeTimeout
	srv.Start()
	e.t.Cleanup(srv.Close)
	return srv
}

func openStream(t *testing.T, url, auth string) *stream {
	t.Helper()
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	r, _ := http.NewRequestWithContext(ctx, http.MethodGet, url, nil)
	if auth != "" {
		r.Header.Set("Authorization", "Bearer "+auth)
	}
	resp, err := http.DefaultClient.Do(r) //nolint:bodyclose // readLines closes the body when the stream ends.
	if err != nil {
		t.Fatal(err)
	}
	s := &stream{t: t, status: resp.StatusCode, header: resp.Header, lines: make(chan string, 64), cancel: cancel}
	go readLines(resp, s.lines)
	return s
}

// readLines sends each line of the body, then closes the body and lines.
func readLines(resp *http.Response, lines chan<- string) {
	defer close(lines)
	defer func() { _ = resp.Body.Close() }()
	sc := bufio.NewScanner(resp.Body)
	for sc.Scan() {
		lines <- sc.Text()
	}
}

// next returns the next event or comment line group, or fails after wait.
// A comment comes back with the name ":".
func (s *stream) next(wait time.Duration) (sseEvent, bool) {
	s.t.Helper()
	var ev sseEvent
	deadline := time.After(wait)
	for {
		select {
		case line, ok := <-s.lines:
			if !ok {
				return ev, false
			}
			s.raw.WriteString(line + "\n")
			switch {
			case line == "":
				if ev.name != "" || ev.data != "" {
					return ev, true
				}
			case strings.HasPrefix(line, ":"):
				ev.name = ":"
			case strings.HasPrefix(line, "event: "):
				ev.name = strings.TrimPrefix(line, "event: ")
			case strings.HasPrefix(line, "data: "):
				ev.data = strings.TrimPrefix(line, "data: ")
			}
		case <-deadline:
			s.t.Fatalf("no event within %s; read so far:\n%s", wait, s.raw.String())
		}
	}
}

// expect skips heartbeats until the event named name.
func (s *stream) expect(name string) map[string]any {
	s.t.Helper()
	for {
		ev, ok := s.next(3 * time.Second)
		if !ok {
			s.t.Fatalf("the stream ended before %q:\n%s", name, s.raw.String())
		}
		if ev.name == ":" {
			continue
		}
		if ev.name != name {
			s.t.Fatalf("event %q (%s), want %q", ev.name, ev.data, name)
		}
		var out map[string]any
		if err := json.Unmarshal([]byte(ev.data), &out); err != nil {
			s.t.Fatalf("data of %q: %v", name, err)
		}
		return out
	}
}

func liveEnv(t *testing.T, heartbeat, maxAge time.Duration) (*env, *live.Hub) {
	hub := live.NewHub()
	e := newEnv(t, func(d *Deps) { d.Live, d.LiveHeartbeat, d.LiveMaxAge = hub, heartbeat, maxAge })
	return e, hub
}

func TestEventStream(t *testing.T) {
	e, hub := liveEnv(t, 100*time.Millisecond, time.Hour)
	// The server's write timeout is shorter than the test: the stream must
	// outlive it.
	srv := e.liveServer(300 * time.Millisecond)
	bob := token(t, tenant, "usr_bob", "member", time.Hour)

	s := openStream(t, srv.URL+"/api/v1/events?session=tab-1", bob)
	if s.status != 200 || s.header.Get("Content-Type") != "text/event-stream" ||
		s.header.Get("Cache-Control") != "no-cache" {
		t.Fatalf("response: %d %v", s.status, s.header)
	}
	ready := s.expect(live.EventReady)
	if ready["session"] != "tab-1" || ready["heartbeat_seconds"] != 1.0 {
		t.Errorf("ready = %v", ready)
	}
	if !strings.Contains(s.raw.String(), "retry: 3000") {
		t.Errorf("no retry line:\n%s", s.raw.String())
	}

	// Heartbeats keep the stream open past the write timeout.
	beats := 0
	for start := time.Now(); time.Since(start) < 700*time.Millisecond; {
		if ev, ok := s.next(time.Second); !ok {
			t.Fatalf("the stream ended:\n%s", s.raw.String())
		} else if ev.name == ":" {
			beats++
		}
	}
	if beats < 3 {
		t.Errorf("%d heartbeats in 700 ms", beats)
	}

	id := uuid.New()
	hub.Publish(live.NewTaskEvent("tenant_other", live.TaskChanged{ID: uuid.New(), Version: 1}))
	hub.Publish(live.NewTaskEvent(tenant, live.TaskChanged{ID: id, Version: 4}))
	if got := s.expect(live.EventTaskChanged); got["id"] != id.String() || got["version"] != 4.0 || got["deleted"] != false {
		t.Errorf("task.changed = %v", got)
	}
	job := uuid.New()
	hub.Publish(live.NewAgentJobEvent(tenant, live.AgentJobChanged{ID: job, TaskID: &id, AgentType: "triage", Status: "completed"}, ""))
	if got := s.expect(live.EventAgentJobChange); got["id"] != job.String() || got["task_id"] != id.String() {
		t.Errorf("agent_job.changed = %v", got)
	}

	// A second stream of the same session closes the first.
	second := openStream(t, srv.URL+"/api/v1/events?session=tab-1", bob)
	second.expect(live.EventReady)
	if got := s.expect(live.EventClosed); got["reason"] != live.ReasonReplaced {
		t.Errorf("closed = %v", got)
	}
	if _, ok := s.next(time.Second); ok {
		t.Error("the replaced stream is still open")
	}
	// What the first stream carried is what the contract describes.
	hr := httptest.NewRequest(http.MethodGet, "/api/v1/events?session=tab-1", nil)
	if err := contractValidator(t).Check(hr, 200, s.header, []byte(s.raw.String())); err != nil {
		t.Error(err)
	}
	for _, name := range []string{"LiveReady", "LiveTaskChanged", "LiveAgentJobChanged", "LiveClosed"} {
		sample := map[string]any{
			"LiveReady":           ready,
			"LiveTaskChanged":     map[string]any{"id": id.String(), "version": 4, "deleted": false},
			"LiveAgentJobChanged": map[string]any{"id": job.String(), "task_id": id.String(), "agent_type": "triage", "status": "completed"},
			"LiveClosed":          map[string]any{"reason": "replaced"},
		}[name]
		if err := contractValidator(t).ValidateSchema(name, sample); err != nil {
			t.Errorf("%s: %v", name, err)
		}
	}

	hub.Close()
	if got := second.expect(live.EventClosed); got["reason"] != live.ReasonShutdown {
		t.Errorf("closed at shutdown = %v", got)
	}
}

func TestEventStreamSessionAndLimits(t *testing.T) {
	e, hub := liveEnv(t, time.Hour, 300*time.Millisecond)
	srv := e.liveServer(0)
	bob := token(t, tenant, "usr_bob", "member", time.Hour)

	// Without a session ID, the credential is the session.
	s := openStream(t, srv.URL+"/api/v1/events", bob)
	if ready := s.expect(live.EventReady); ready["session"] != "credential" || ready["heartbeat_seconds"] != 3600.0 {
		t.Errorf("ready = %v", ready)
	}
	if hub.Len() != 1 {
		t.Errorf("Len = %d", hub.Len())
	}
	// The stream ends after its maximum age, so the client reconnects with
	// a current token.
	if got := s.expect(live.EventClosed); got["reason"] != live.ReasonExpired {
		t.Errorf("closed = %v", got)
	}

	for name, rq := range map[string]req{
		"bad session":    {method: "GET", path: "/api/v1/events?session=" + strings.Repeat("x", 65)},
		"bad characters": {method: "GET", path: "/api/v1/events?session=a%20b"},
	} {
		if r := e.do(rq); r.status != 400 || r.errCode() != CodeInvalidRequest {
			t.Errorf("%s: %d %s", name, r.status, r.raw)
		}
	}
	if r := e.do(req{method: "GET", path: "/api/v1/events", as: "none"}); r.status != 401 {
		t.Errorf("no credentials: %d %s", r.status, r.raw)
	}
	// A token in the URL is not a credential (decision 20).
	if r := e.do(req{method: "GET", path: "/api/v1/events?access_token=" + bob, as: "none"}); r.status != 401 {
		t.Errorf("a token in the URL: %d", r.status)
	}

	// A client that goes away leaves the hub.
	gone := openStream(t, srv.URL+"/api/v1/events?session=gone", bob)
	gone.expect(live.EventReady)
	gone.cancel()
	deadline := time.Now().Add(2 * time.Second)
	for hub.Len() != 0 && time.Now().Before(deadline) {
		time.Sleep(10 * time.Millisecond)
	}
	if hub.Len() != 0 {
		t.Errorf("Len after the client left = %d", hub.Len())
	}
}

// With no hub in Deps, the router makes its own.
func TestEventStreamDefaults(t *testing.T) {
	e := newEnv(t)
	if e.deps.Live != nil {
		t.Skip("the env sets a hub")
	}
	srv := e.liveServer(0)
	s := openStream(t, srv.URL+"/api/v1/events?session=x", token(t, tenant, "usr_bob", "member", time.Hour))
	if ready := s.expect(live.EventReady); ready["heartbeat_seconds"] != 15.0 {
		t.Errorf("ready = %v", ready)
	}
}

// brokenWriter is a client that stops reading: each write after the first
// ok writes fails.
type brokenWriter struct {
	header http.Header
	ok     int
	writes int
}

func (b *brokenWriter) Header() http.Header { return b.header }
func (b *brokenWriter) WriteHeader(int)     {}
func (b *brokenWriter) Flush()              {}
func (b *brokenWriter) Write(p []byte) (int, error) {
	if b.writes >= b.ok {
		return 0, errors.New("the client went away")
	}
	b.writes++
	return len(p), nil
}

// TestEventStreamEndsWhenAWriteFails: a failed write at each step (retry,
// ready, heartbeat, event) ends the handler and frees its place in the hub.
func TestEventStreamEndsWhenAWriteFails(t *testing.T) {
	for name, tc := range map[string]struct {
		ok        int
		heartbeat time.Duration
		publish   bool
	}{
		"retry":     {0, time.Hour, false},
		"ready":     {1, time.Hour, false},
		"heartbeat": {2, 10 * time.Millisecond, false},
		"event":     {2, time.Hour, true},
	} {
		t.Run(name, func(t *testing.T) {
			e, hub := liveEnv(t, tc.heartbeat, time.Hour)
			r := httptest.NewRequest(http.MethodGet, "/api/v1/events?session=s", nil)
			r.Header.Set("Authorization", "Bearer "+token(t, tenant, "usr_bob", "member", time.Hour))
			done := make(chan struct{})
			go func() {
				defer close(done)
				e.handler.ServeHTTP(&brokenWriter{header: http.Header{}, ok: tc.ok}, r)
			}()
			if tc.publish {
				deadline := time.Now().Add(2 * time.Second)
				for hub.Len() == 0 && time.Now().Before(deadline) {
					time.Sleep(5 * time.Millisecond)
				}
				hub.Publish(live.NewTaskEvent(tenant, live.TaskChanged{ID: uuid.New(), Version: 1}))
			}
			select {
			case <-done:
			case <-time.After(3 * time.Second):
				t.Fatal("the handler did not stop after a failed write")
			}
			if n := hub.Len(); n != 0 {
				t.Errorf("hub still holds %d streams", n)
			}
		})
	}
}
