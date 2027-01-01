package live

import (
	"encoding/json"
	"fmt"
	"testing"

	"github.com/google/uuid"
)

var (
	ann   = Viewer{TenantID: "t1", UserID: "usr_ann"}
	bob   = Viewer{TenantID: "t1", UserID: "usr_bob"}
	admin = Viewer{TenantID: "t1", UserID: "usr_root", Admin: true}
	eve   = Viewer{TenantID: "t2", UserID: "usr_eve", Admin: true}
)

func closedWith(t *testing.T, s *Subscription, reason string) {
	t.Helper()
	select {
	case <-s.Done():
	default:
		t.Fatalf("the stream is open, want closed with %q", reason)
	}
	if s.Reason() != reason {
		t.Errorf("reason = %q, want %q", s.Reason(), reason)
	}
}

func open(t *testing.T, s *Subscription) {
	t.Helper()
	select {
	case <-s.Done():
		t.Fatalf("the stream is closed: %q", s.Reason())
	default:
	}
}

func TestParse(t *testing.T) {
	id, task := uuid.New(), uuid.New()
	e, err := Parse(fmt.Appendf(nil, `{"kind":"task","tenant_id":"t1","id":%q,"version":3,"deleted":true}`, id))
	if err != nil || e.Name != EventTaskChanged || e.TenantID != "t1" {
		t.Fatalf("task: %+v, %v", e, err)
	}
	var tc TaskChanged
	if err := json.Unmarshal(e.Data, &tc); err != nil || tc != (TaskChanged{ID: id, Version: 3, Deleted: true}) {
		t.Errorf("task data = %s", e.Data)
	}

	e, err = Parse(fmt.Appendf(nil, `{"kind":"agent_job","tenant_id":"t1","id":%q,"task_id":%q,"agent_type":"triage","status":"succeeded"}`, id, task))
	if err != nil || e.Name != EventAgentJobChange {
		t.Fatalf("job: %+v, %v", e, err)
	}
	var jc map[string]any
	_ = json.Unmarshal(e.Data, &jc)
	if jc["task_id"] != task.String() || jc["agent_type"] != "triage" || jc["status"] != "succeeded" || len(jc) != 4 {
		t.Errorf("job data = %s", e.Data)
	}

	for name, payload := range map[string]string{
		"not JSON":     `{`,
		"no tenant":    fmt.Sprintf(`{"kind":"task","id":%q}`, id),
		"no ID":        `{"kind":"task","tenant_id":"t1"}`,
		"unknown kind": fmt.Sprintf(`{"kind":"comment","tenant_id":"t1","id":%q}`, id),
	} {
		if _, err := Parse([]byte(payload)); err == nil {
			t.Errorf("%s: no error", name)
		}
	}
}

func TestVisibility(t *testing.T) {
	task := uuid.New()
	taskEvent := NewTaskEvent("t1", TaskChanged{ID: uuid.New(), Version: 1})
	onTask := NewAgentJobEvent("t1", AgentJobChanged{ID: uuid.New(), TaskID: &task, AgentType: "triage", Status: "pending"}, "")
	brief := NewAgentJobEvent("t1", AgentJobChanged{ID: uuid.New(), AgentType: "digest", Status: "succeeded"}, "usr_ann")
	system := NewAgentJobEvent("t1", AgentJobChanged{ID: uuid.New(), AgentType: "digest", Status: "failed"}, "")
	for _, tc := range []struct {
		name string
		e    Event
		v    Viewer
		want bool
	}{
		{"a task, same tenant", taskEvent, bob, true},
		{"a task, other tenant", taskEvent, eve, false},
		{"a task's job", onTask, bob, true},
		{"a task's job, other tenant", onTask, eve, false},
		{"a brief, its person", brief, ann, true},
		{"a brief, someone else", brief, bob, false},
		{"a brief, an admin", brief, admin, true},
		{"a job for no one, a member", system, ann, false},
		{"a job for no one, an admin", system, admin, true},
	} {
		if got := tc.e.VisibleTo(tc.v); got != tc.want {
			t.Errorf("%s: %v", tc.name, got)
		}
	}
}

func TestHubDeliversByTenant(t *testing.T) {
	h := NewHub()
	a, e := h.Subscribe(ann, "tab-1"), h.Subscribe(eve, "tab-1")
	ev := NewTaskEvent("t1", TaskChanged{ID: uuid.New(), Version: 2})
	h.Publish(ev)
	select {
	case got := <-a.Events():
		if string(got.Data) != string(ev.Data) {
			t.Errorf("got %s", got.Data)
		}
	default:
		t.Fatal("ann got nothing")
	}
	select {
	case got := <-e.Events():
		t.Errorf("another tenant got %s", got.Data)
	default:
	}
	if h.Len() != 2 {
		t.Errorf("Len = %d", h.Len())
	}
}

func TestHubOneStreamPerSession(t *testing.T) {
	h := NewHub()
	first := h.Subscribe(ann, "tab-1")
	other := h.Subscribe(ann, "tab-2")
	bobs := h.Subscribe(bob, "tab-1") // the same session ID for another person
	second := h.Subscribe(ann, "tab-1")
	closedWith(t, first, ReasonReplaced)
	open(t, second)
	open(t, other)
	open(t, bobs)
	if h.Len() != 3 {
		t.Errorf("Len = %d, want 3", h.Len())
	}
	// Closing the replaced stream late must not remove its successor.
	first.Close()
	if h.Len() != 3 {
		t.Errorf("Len after the old stream's Close = %d", h.Len())
	}
	second.Close()
	second.Close()
	if h.Len() != 2 || second.Reason() != "" {
		t.Errorf("Len = %d, reason %q", h.Len(), second.Reason())
	}
}

func TestHubBoundsStreamsPerPerson(t *testing.T) {
	h := NewHub()
	var subs []*Subscription
	for i := range MaxStreamsPerUser {
		subs = append(subs, h.Subscribe(ann, fmt.Sprintf("tab-%d", i)))
	}
	bobs := h.Subscribe(bob, "tab-x")
	extra := h.Subscribe(ann, "tab-extra")
	closedWith(t, subs[0], ReasonReplaced)
	open(t, subs[1])
	open(t, extra)
	open(t, bobs)
	if h.Len() != MaxStreamsPerUser+1 {
		t.Errorf("Len = %d", h.Len())
	}
}

func TestHubClosesALaggingStream(t *testing.T) {
	h := NewHub()
	h.buffer = 2
	slow := h.Subscribe(ann, "slow")
	for i := range 3 {
		h.Publish(NewTaskEvent("t1", TaskChanged{ID: uuid.New(), Version: i + 1}))
	}
	closedWith(t, slow, ReasonLagging)
	if h.Len() != 0 {
		t.Errorf("Len = %d", h.Len())
	}
	// A new stream for the session works.
	again := h.Subscribe(ann, "slow")
	h.Publish(NewTaskEvent("t1", TaskChanged{ID: uuid.New(), Version: 1}))
	if len(again.Events()) != 1 {
		t.Errorf("the new stream has %d events", len(again.Events()))
	}
}

func TestHubResetAndClose(t *testing.T) {
	h := NewHub()
	a := h.Subscribe(ann, "x")
	h.Reset(ReasonLagging)
	closedWith(t, a, ReasonLagging)
	b := h.Subscribe(ann, "x")
	open(t, b)
	h.Close()
	closedWith(t, b, ReasonShutdown)
	late := h.Subscribe(bob, "y")
	closedWith(t, late, ReasonShutdown)
	late.Close()
	if h.Len() != 0 {
		t.Errorf("Len = %d", h.Len())
	}
}
