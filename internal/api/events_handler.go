package api

import (
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"regexp"
	"time"

	"github.com/rtrtarun/taskify/internal/live"
)

// Defaults of the event stream (GET /api/v1/events).
const (
	// DefaultLiveHeartbeat is the gap between two comment lines, well under
	// the idle timeout of common proxies (60 s).
	DefaultLiveHeartbeat = 15 * time.Second
	// DefaultLiveMaxAge ends a stream, so the client connects again with a
	// current token: the stream was authenticated only when it opened.
	DefaultLiveMaxAge = 30 * time.Minute
	// liveRetryMS is the reconnection delay the stream suggests.
	liveRetryMS = 3000
)

var liveSession = regexp.MustCompile(`^[A-Za-z0-9._-]{1,64}$`)

type liveReadyJSON struct {
	Session          string `json:"session"`
	HeartbeatSeconds int    `json:"heartbeat_seconds"`
}

type liveClosedJSON struct {
	Reason string `json:"reason"`
}

// streamEvents serves GET /api/v1/events: change notices for the caller's
// tenant as Server-Sent Events (milestones F7). The caller authenticates with
// the usual header, never a token in the URL (decision 20). The hub holds one
// stream for each session; a newer one closes this one with "replaced".
func (h *handlers) streamEvents(w http.ResponseWriter, r *http.Request) {
	session := r.URL.Query().Get("session")
	shown := session
	if session == "" {
		// Without a session ID, the credential is the session.
		sum := sha256.Sum256([]byte(r.Header.Get("Authorization") + "\x00" + identity(r).UserID))
		session, shown = "credential-"+hex.EncodeToString(sum[:8]), "credential"
	} else if !liveSession.MatchString(session) {
		h.fail(w, r, badRequest("session must be 1 to 64 letters, digits, dots, hyphens, or underscores"))
		return
	}
	rc := http.NewResponseController(w)
	// The server's write timeout is for ordinary responses; a stream stays
	// open until it ends. A writer that cannot change its deadline (a test
	// recorder) is fine as it is.
	_ = rc.SetWriteDeadline(time.Time{})
	_ = rc.SetReadDeadline(time.Time{})

	who := identity(r)
	sub := h.live.Subscribe(live.Viewer{TenantID: who.TenantID, UserID: who.UserID, Admin: who.IsAdmin()}, session)
	defer sub.Close()

	hdr := w.Header()
	hdr.Set("Content-Type", "text/event-stream")
	hdr.Set("Cache-Control", "no-cache")
	hdr.Set("X-Accel-Buffering", "no") // nginx: do not buffer the stream
	w.WriteHeader(http.StatusOK)

	send := func(event string, data any) bool {
		raw, ok := data.(json.RawMessage)
		if !ok {
			raw, _ = json.Marshal(data) // the data types here always encode
		}
		if _, err := fmt.Fprintf(w, "event: %s\ndata: %s\n\n", event, raw); err != nil {
			return false
		}
		return rc.Flush() == nil
	}
	if _, err := fmt.Fprintf(w, "retry: %d\n", liveRetryMS); err != nil {
		return
	}
	if !send(live.EventReady, liveReadyJSON{Session: shown, HeartbeatSeconds: max(1, int(h.liveHeartbeat/time.Second))}) {
		return
	}

	heartbeat := time.NewTicker(h.liveHeartbeat)
	defer heartbeat.Stop()
	maxAge := time.NewTimer(h.liveMaxAge)
	defer maxAge.Stop()
	for {
		select {
		case <-r.Context().Done():
			return
		case <-sub.Done():
			if reason := sub.Reason(); reason != "" {
				send(live.EventClosed, liveClosedJSON{Reason: reason})
			}
			return
		case <-maxAge.C:
			send(live.EventClosed, liveClosedJSON{Reason: live.ReasonExpired})
			return
		case <-heartbeat.C:
			if _, err := fmt.Fprint(w, ": ping\n\n"); err != nil || rc.Flush() != nil {
				return
			}
		case e := <-sub.Events():
			if !send(e.Name, e.Data) {
				return
			}
		}
	}
}
