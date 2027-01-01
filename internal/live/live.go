// Package live fans change notices out to the Server-Sent Events streams of
// GET /api/v1/events (milestones F7, architecture section 9.6, decisions 14
// and 20).
//
// PostgreSQL is the source: triggers on tasks, task_comments,
// task_dependencies, and agent_jobs send a NOTIFY on the channel Channel when
// a transaction commits (migration 000011). Each replica listens, parses the
// notices with Parse, and gives them to its Hub, which hands each one to the
// streams that may see it. A notice names what changed, never its content:
// the client reads the data again through the REST API, with its own access
// checks.
package live

import (
	"encoding/json"
	"fmt"
	"sync"

	"github.com/google/uuid"

	"github.com/rtrtarun/taskify/internal/domain"
)

// Channel is the PostgreSQL NOTIFY channel the triggers write to.
const Channel = "taskify_live"

// Event names on the stream.
const (
	EventReady          = "ready"
	EventTaskChanged    = "task.changed"
	EventAgentJobChange = "agent_job.changed"
	EventClosed         = "closed"
)

// Reasons a stream is closed, sent in the closed event.
const (
	ReasonReplaced = "replaced"
	ReasonExpired  = "expired"
	ReasonLagging  = "lagging"
	ReasonShutdown = "shutdown"
)

// Viewer is the caller a stream is for.
type Viewer struct {
	TenantID string
	UserID   string
	Admin    bool
}

// Event is one change notice for a tenant.
type Event struct {
	// Name is the SSE event name: EventTaskChanged or EventAgentJobChange.
	Name     string
	TenantID string
	// Data is the JSON of the event's data line.
	Data json.RawMessage
	// job is set for an agent job notice; it decides who may see it.
	job *domain.AgentJob
}

// VisibleTo reports whether v may receive e: the same tenant and, for an
// agent job, the visibility rule of the job (contract/RULES.md R7.7).
func (e Event) VisibleTo(v Viewer) bool {
	if e.TenantID != v.TenantID {
		return false
	}
	return e.job == nil || e.job.VisibleTo(v.UserID, v.Admin)
}

// notice is the JSON that the triggers send.
type notice struct {
	Kind      string     `json:"kind"`
	TenantID  string     `json:"tenant_id"`
	ID        uuid.UUID  `json:"id"`
	Version   int        `json:"version"`
	Deleted   bool       `json:"deleted"`
	TaskID    *uuid.UUID `json:"task_id"`
	AgentType string     `json:"agent_type"`
	Status    string     `json:"status"`
	UserID    string     `json:"user_id"`
}

// TaskChanged is the data of the task.changed event (LiveTaskChanged).
type TaskChanged struct {
	ID      uuid.UUID `json:"id"`
	Version int       `json:"version"`
	Deleted bool      `json:"deleted"`
}

// AgentJobChanged is the data of the agent_job.changed event
// (LiveAgentJobChanged).
type AgentJobChanged struct {
	ID        uuid.UUID  `json:"id"`
	TaskID    *uuid.UUID `json:"task_id"`
	AgentType string     `json:"agent_type"`
	Status    string     `json:"status"`
}

// Parse reads a NOTIFY payload from the triggers.
func Parse(payload []byte) (Event, error) {
	var n notice
	if err := json.Unmarshal(payload, &n); err != nil {
		return Event{}, fmt.Errorf("live: notice: %w", err)
	}
	if n.TenantID == "" || n.ID == uuid.Nil {
		return Event{}, fmt.Errorf("live: notice without a tenant or an ID: %s", payload)
	}
	switch n.Kind {
	case "task":
		return NewTaskEvent(n.TenantID, TaskChanged{ID: n.ID, Version: n.Version, Deleted: n.Deleted}), nil
	case "agent_job":
		return NewAgentJobEvent(n.TenantID, AgentJobChanged{ID: n.ID, TaskID: n.TaskID, AgentType: n.AgentType, Status: n.Status}, n.UserID), nil
	}
	return Event{}, fmt.Errorf("live: unknown notice kind %q", n.Kind)
}

// NewTaskEvent returns a task.changed event, which every member of the
// tenant may see.
func NewTaskEvent(tenantID string, c TaskChanged) Event {
	data, _ := json.Marshal(c) // a struct of plain fields always encodes
	return Event{Name: EventTaskChanged, TenantID: tenantID, Data: data}
}

// NewAgentJobEvent returns an agent_job.changed event. person is the person
// a job without a task is for (a morning brief's recipient), or "".
func NewAgentJobEvent(tenantID string, c AgentJobChanged, person string) Event {
	data, _ := json.Marshal(c)
	job := &domain.AgentJob{TaskID: c.TaskID}
	if c.TaskID == nil && person != "" {
		job.InputContext, _ = json.Marshal(map[string]string{"user_id": person})
	}
	return Event{Name: EventAgentJobChange, TenantID: tenantID, Data: data, job: job}
}

// DefaultBuffer is how many notices a stream may have waiting before the
// hub closes it as lagging.
const DefaultBuffer = 256

// MaxStreamsPerUser bounds the sessions of one person on one replica. A new
// stream past the bound closes that person's oldest stream.
const MaxStreamsPerUser = 16

// Hub hands events to the subscribed streams of this replica. It holds at
// most one stream for each session: a new one closes the older.
type Hub struct {
	mu     sync.Mutex
	subs   map[string]*Subscription
	seq    uint64
	buffer int
	closed bool
}

// NewHub returns an empty hub.
func NewHub() *Hub { return &Hub{subs: map[string]*Subscription{}, buffer: DefaultBuffer} }

// Subscription is one stream's place in the hub.
type Subscription struct {
	hub    *Hub
	key    string
	viewer Viewer
	seq    uint64
	events chan Event
	done   chan struct{}
	once   sync.Once
	reason string
}

func sessionKey(v Viewer, session string) string {
	return v.TenantID + "\x00" + v.UserID + "\x00" + session
}

// Subscribe adds a stream for v's session. An earlier stream of the same
// session is closed with ReasonReplaced. After Close, it returns a
// subscription that is already closed with ReasonShutdown.
func (h *Hub) Subscribe(v Viewer, session string) *Subscription {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.seq++
	s := &Subscription{hub: h, key: sessionKey(v, session), viewer: v, seq: h.seq,
		events: make(chan Event, h.buffer), done: make(chan struct{})}
	if h.closed {
		s.end(ReasonShutdown)
		return s
	}
	if old := h.subs[s.key]; old != nil {
		old.end(ReasonReplaced)
	}
	h.subs[s.key] = s
	// The bound per person: close the oldest of their other streams.
	var oldest *Subscription
	n := 0
	for _, o := range h.subs {
		if o.viewer.TenantID == v.TenantID && o.viewer.UserID == v.UserID {
			n++
			if o != s && (oldest == nil || o.seq < oldest.seq) {
				oldest = o
			}
		}
	}
	if n > MaxStreamsPerUser && oldest != nil {
		delete(h.subs, oldest.key)
		oldest.end(ReasonReplaced)
	}
	return s
}

// Publish hands e to each stream that may see it. It never blocks: a stream
// whose buffer is full is closed with ReasonLagging, and its client reads
// its data again when it reconnects.
func (h *Hub) Publish(e Event) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for key, s := range h.subs {
		if !e.VisibleTo(s.viewer) {
			continue
		}
		select {
		case s.events <- e:
		default:
			delete(h.subs, key)
			s.end(ReasonLagging)
		}
	}
}

// Len is the number of open streams.
func (h *Hub) Len() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.subs)
}

// Reset ends every open stream with reason. Later streams are accepted.
func (h *Hub) Reset(reason string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for key, s := range h.subs {
		delete(h.subs, key)
		s.end(reason)
	}
}

// Close ends every stream with ReasonShutdown, and every later one at once.
func (h *Hub) Close() {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.closed = true
	for key, s := range h.subs {
		delete(h.subs, key)
		s.end(ReasonShutdown)
	}
}

// Events delivers the stream's notices.
func (s *Subscription) Events() <-chan Event { return s.events }

// Done is closed when the hub ends the stream or Close is called.
func (s *Subscription) Done() <-chan struct{} { return s.done }

// Reason says why the hub ended the stream, or "" after Close.
func (s *Subscription) Reason() string {
	<-s.done
	return s.reason
}

// Close removes the stream from the hub. It is safe to call more than once.
func (s *Subscription) Close() {
	s.hub.mu.Lock()
	defer s.hub.mu.Unlock()
	if s.hub.subs[s.key] == s {
		delete(s.hub.subs, s.key)
	}
	s.end("")
}

// end closes done once, with reason. The caller holds the hub's lock.
func (s *Subscription) end(reason string) {
	s.once.Do(func() {
		s.reason = reason
		close(s.done)
	})
}
