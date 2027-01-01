package agentpulse

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/rtrtarun/taskify/internal/observability"
	"github.com/rtrtarun/taskify/tests/mockagentpulse"
)

func newMock(t *testing.T) (*mockagentpulse.Server, string) {
	t.Helper()
	m := mockagentpulse.New()
	ts := httptest.NewServer(m)
	t.Cleanup(ts.Close)
	return m, ts.URL
}

func decode(t *testing.T, r mockagentpulse.Request) map[string]any {
	t.Helper()
	var v map[string]any
	if err := r.JSON(&v); err != nil {
		t.Fatal(err)
	}
	return v
}

func TestNotifySendsBodyAndHeaders(t *testing.T) {
	mock, url := newMock(t)
	c := New(url+"/", "secret-key")

	body := json.RawMessage(`{"idempotencyKey":"k1","tenantId":"t","userId":"u","eventType":"task.created","title":"x","body":"y","payload":{"bypassDigest":true}}`)
	// A context carrying a trace, as the relay builds from an outbox row.
	ctx := observability.ExtractTraceContext(context.Background(),
		map[string]string{"traceparent": "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01"})
	if err := c.Notify(ctx, body); err != nil {
		t.Fatal(err)
	}
	reqs := mock.RequestsTo("POST", "/v1/notify")
	if len(reqs) != 1 {
		t.Fatalf("requests = %d", len(reqs))
	}
	r := reqs[0]
	if string(r.Body) != string(body) {
		t.Errorf("body was modified:\n got %s\nwant %s", r.Body, body)
	}
	if r.Header.Get("Authorization") != "Bearer secret-key" || r.Header.Get("Content-Type") != "application/json" {
		t.Errorf("headers = %v", r.Header)
	}
	if tp := r.Header.Get("traceparent"); !strings.HasPrefix(tp, "00-0af7651916cd43dd8448eb211c80319c-") {
		t.Errorf("traceparent = %q, want the same trace ID", tp)
	}
	// A duplicate is acknowledged with 200 and is a success.
	if err := c.Notify(context.Background(), body); err != nil {
		t.Errorf("duplicate notify: %v", err)
	}
}

func TestNotifyRewritesLegacyBypassKey(t *testing.T) {
	mock, url := newMock(t)
	c := New(url, "k")
	body := json.RawMessage(`{"idempotencyKey":"k1","tenantId":"t","userId":"u","eventType":"e","title":"x","body":"y","payload":{"bypass_digest":true,"taskId":"1"}}`)
	if err := c.Notify(context.Background(), body); err != nil {
		t.Fatal(err)
	}
	p := decode(t, mock.RequestsTo("POST", "/v1/notify")[0])["payload"].(map[string]any)
	if p["bypassDigest"] != true || p["bypass_digest"] != nil || p["taskId"] != "1" {
		t.Errorf("payload = %v", p)
	}
	if err := c.Notify(context.Background(), json.RawMessage(`{"bypass_digest": `)); err == nil {
		t.Error("malformed body was accepted")
	}
}

func TestOtherCalls(t *testing.T) {
	mock, url := newMock(t)
	c := New(url, "k")
	ctx := context.Background()

	// last returns the only request made since the previous call, checking
	// its method, path, query, and exact body.
	seen := 0
	last := func(method, path, query, body string) {
		t.Helper()
		reqs := mock.Requests()
		if len(reqs) != seen+1 {
			t.Fatalf("%s %s: %d new requests, want 1", method, path, len(reqs)-seen)
		}
		r := reqs[seen]
		seen++
		if r.Method != method || r.Path != path || r.Query != query {
			t.Errorf("request = %s %s?%s, want %s %s?%s", r.Method, r.Path, r.Query, method, path, query)
		}
		if strings.TrimSpace(string(r.Body)) != body {
			t.Errorf("%s %s body:\n got %s\nwant %s", method, path, r.Body, body)
		}
		if r.Header.Get("Authorization") != "Bearer k" {
			t.Errorf("%s %s: Authorization = %q", method, path, r.Header.Get("Authorization"))
		}
	}

	mock.SeedNotification("n1", map[string]any{"tenantId": "t", "userId": "u"})
	if err := c.RecordFeedback(ctx, Feedback{NotificationID: "n1", TenantID: "t", UserID: "u", Signal: "snoozed", SnoozeDuration: "2h"}); err != nil {
		t.Fatal(err)
	}
	last("POST", "/v1/feedback", "", `{"notificationId":"n1","tenantId":"t","userId":"u","signal":"snoozed","snoozeDuration":"2h"}`)
	// AP-12: without a notification, notificationId is left out, not sent
	// empty.
	if err := c.RecordFeedback(ctx, Feedback{TenantID: "t", UserID: "u", Signal: "dismissed", TaskID: "task-1"}); err != nil {
		t.Fatal(err)
	}
	last("POST", "/v1/feedback", "", `{"tenantId":"t","userId":"u","signal":"dismissed","taskId":"task-1"}`)
	if err := c.RecordFeedback(ctx, Feedback{TenantID: "t", UserID: "u", Signal: "shrug"}); err == nil {
		t.Error("an invalid signal was accepted")
	}
	seen++

	id, err := c.CreateRule(ctx, Rule{TenantID: "t", Name: "low", MatchAny: []RuleMatch{{PayloadMatch: map[string]any{"priority": "p4_low"}}}, Channels: []string{"digest"}})
	if err != nil || id == "" {
		t.Fatalf("CreateRule = %q, %v", id, err)
	}
	last("POST", "/v1/rules", "", `{"tenantId":"t","name":"low","matchAny":[{"payloadMatch":{"priority":"p4_low"}}],"channels":["digest"]}`)

	raw, err := c.ListRules(ctx, "t")
	if err != nil || !strings.Contains(string(raw), `"id":"`+id+`"`) {
		t.Fatalf("ListRules = %s, %v", raw, err)
	}
	last("GET", "/v1/rules", "tenantId=t", "")

	sid := mock.SeedSuggestion(map[string]any{"tenantId": "t.a-1", "proposedAdjustment": 5.0})
	listed, err := c.LearningSuggestions(ctx, "t.a-1")
	if err != nil || len(listed) != 1 || listed[0].ID != sid || listed[0].Body.ProposedAdjustment != 5 {
		t.Fatalf("LearningSuggestions = %+v, %v", listed, err)
	}
	last("GET", "/v1/learning/suggestions", "tenantId=t.a-1", "")
	decided, err := c.ReviewLearningSuggestion(ctx, "t.a-1", sid, "approve", "usr_admin")
	if err != nil || decided.ID != sid || decided.Status != SuggestionApproved || decided.Body.ProposedAdjustment != 5 {
		t.Fatalf("ReviewLearningSuggestion = %+v, %v", decided, err)
	}
	last("POST", "/v1/learning/suggestions/"+sid+"/decision", "", `{"decidedBy":"usr_admin","decision":"approve","tenantId":"t.a-1"}`)
	if _, err := c.ReviewLearningSuggestion(ctx, "t.a-1", "missing", "approve", "u"); err == nil {
		t.Error("unknown suggestion did not fail")
	}
	seen++
	// Another tenant's suggestion is not found (AP-12).
	other := mock.SeedSuggestion(map[string]any{"tenantId": "t", "proposedAdjustment": -5.0})
	var se *StatusError
	if _, err := c.ReviewLearningSuggestion(ctx, "t.a-1", other, "approve", "u"); !errors.As(err, &se) || se.Code != 404 {
		t.Errorf("another tenant's suggestion: %v", err)
	}
	seen++

	mock.SeedFeed("t", "usr 1", mockagentpulse.FeedItem{"id": "n2"}, mockagentpulse.FeedItem{"id": "n1"})
	raw, err = c.InAppFeed(ctx, "t", "usr 1", 1, "")
	if err != nil || !strings.Contains(string(raw), `"n2"`) || !strings.Contains(string(raw), `"nextCursor":"1"`) {
		t.Fatalf("InAppFeed = %s, %v", raw, err)
	}
	last("GET", "/v1/tenants/t/users/usr 1/in-app-feed", "limit=1", "")
	raw, err = c.InAppFeed(ctx, "t", "usr 1", 0, "1")
	if err != nil || !strings.Contains(string(raw), `"n1"`) {
		t.Fatalf("InAppFeed next page = %s, %v", raw, err)
	}
	last("GET", "/v1/tenants/t/users/usr 1/in-app-feed", "cursor=1", "")
}

func TestErrorClassification(t *testing.T) {
	mock, url := newMock(t)
	c := New(url, "k", WithBreaker(nil))
	body := json.RawMessage(`{"idempotencyKey":"k","tenantId":"t","userId":"u","eventType":"e","title":"x","body":"y"}`)

	for _, tc := range []struct {
		status    int
		retryable bool
	}{
		{http.StatusServiceUnavailable, true},
		{http.StatusInternalServerError, true},
		{http.StatusTooManyRequests, true},
		{http.StatusBadRequest, false},
		{http.StatusUnauthorized, false},
		{http.StatusUnprocessableEntity, false},
	} {
		mock.FailNext("POST", "/v1/notify", tc.status, 1)
		err := c.Notify(context.Background(), body)
		var se *StatusError
		if !errors.As(err, &se) || se.Code != tc.status {
			t.Fatalf("status %d: error = %v", tc.status, err)
		}
		if Retryable(err) != tc.retryable {
			t.Errorf("status %d: Retryable = %v, want %v", tc.status, Retryable(err), tc.retryable)
		}
		if !strings.Contains(err.Error(), "scripted failure") || strings.Contains(err.Error(), "k\"") {
			t.Errorf("error text = %q", err)
		}
	}

	if !IsUpstream(ErrCircuitOpen) || IsUpstream(errors.New("local bug")) || IsUpstream(nil) {
		t.Error("IsUpstream misclassifies")
	}
	if Retryable(nil) {
		t.Error("nil error is retryable")
	}
	if !Retryable(ErrCircuitOpen) {
		t.Error("an open circuit must be retryable")
	}

	unreachable := New("http://127.0.0.1:1", "k", WithBreaker(nil))
	err := unreachable.Notify(context.Background(), body)
	if err == nil || !Retryable(err) {
		t.Errorf("connection refused: error = %v, retryable %v", err, Retryable(err))
	}
	if !IsUpstream(err) {
		t.Errorf("connection refused is not upstream: %v", err)
	}

	slow := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		time.Sleep(200 * time.Millisecond)
	}))
	defer slow.Close()
	timeout := New(slow.URL, "k", WithBreaker(nil), WithHTTPClient(&http.Client{Timeout: 20 * time.Millisecond}))
	if err := timeout.Notify(context.Background(), body); err == nil || !Retryable(err) {
		t.Errorf("timeout: error = %v", err)
	}
}

func TestClientWithBreaker(t *testing.T) {
	mock, url := newMock(t)
	now := time.Unix(0, 0)
	clock := func() time.Time { return now }
	c := New(url, "k", WithBreaker(NewBreaker(20, 0.5, 10*time.Second).WithClock(clock)))
	body := json.RawMessage(`{"idempotencyKey":"k","tenantId":"t","userId":"u","eventType":"e","title":"x","body":"y"}`)

	mock.FailNext("POST", "/v1/notify", http.StatusServiceUnavailable, -1)
	for i := 0; i < 20; i++ {
		_ = c.Notify(context.Background(), body)
	}
	if c.BreakerState() != BreakerOpen {
		t.Fatalf("state = %s, want open after 20 failures", c.BreakerState())
	}
	sent := len(mock.Requests())
	if err := c.Notify(context.Background(), body); !errors.Is(err, ErrCircuitOpen) {
		t.Fatalf("error = %v, want ErrCircuitOpen", err)
	}
	if len(mock.Requests()) != sent {
		t.Error("a request reached AgentPulse while the circuit was open")
	}

	mock.ClearFailures()
	now = now.Add(10 * time.Second)
	if err := c.Notify(context.Background(), body); err != nil {
		t.Fatalf("trial request: %v", err)
	}
	if c.BreakerState() != BreakerClosed {
		t.Errorf("state = %s, want closed after a successful trial", c.BreakerState())
	}

	// 4xx responses never open the breaker.
	mock.FailNext("POST", "/v1/notify", http.StatusBadRequest, -1)
	for i := 0; i < 30; i++ {
		_ = c.Notify(context.Background(), body)
	}
	if c.BreakerState() != BreakerClosed {
		t.Errorf("state = %s after 4xx responses, want closed", c.BreakerState())
	}
	if New(url, "k", WithBreaker(nil)).BreakerState() != BreakerClosed {
		t.Error("a client without a breaker must report closed")
	}
}

func TestBreaker(t *testing.T) {
	now := time.Unix(0, 0)
	newB := func() *Breaker {
		return NewBreaker(20, 0.5, 10*time.Second).WithClock(func() time.Time { return now })
	}
	record := func(b *Breaker, failures, successes int) {
		for i := 0; i < failures; i++ {
			b.Allow()
			b.Record(true)
		}
		for i := 0; i < successes; i++ {
			b.Allow()
			b.Record(false)
		}
	}

	t.Run("stays closed at exactly 50 percent", func(t *testing.T) {
		b := newB()
		record(b, 10, 10)
		if b.State() != BreakerClosed {
			t.Errorf("state = %s", b.State())
		}
	})

	t.Run("stays closed until the window is full", func(t *testing.T) {
		b := newB()
		record(b, 19, 0)
		if b.State() != BreakerClosed {
			t.Errorf("state = %s after 19 requests", b.State())
		}
		record(b, 1, 0)
		if b.State() != BreakerOpen {
			t.Errorf("state = %s after 20 failures", b.State())
		}
	})

	t.Run("opens above 50 percent and the window rolls", func(t *testing.T) {
		b := newB()
		record(b, 0, 10)
		record(b, 10, 0) // 10 of 20: closed
		if b.State() != BreakerClosed {
			t.Fatalf("state = %s", b.State())
		}
		record(b, 1, 0) // the oldest success rolls out: 11 of 20
		if b.State() != BreakerOpen {
			t.Errorf("state = %s, want open", b.State())
		}
	})

	t.Run("cooldown, one trial, then close or reopen", func(t *testing.T) {
		now = time.Unix(0, 0)
		b := newB()
		record(b, 20, 0)
		if b.Allow() {
			t.Fatal("allowed while open")
		}
		now = now.Add(9 * time.Second)
		if b.Allow() {
			t.Fatal("allowed before the cooldown ended")
		}
		now = now.Add(time.Second)
		if b.State() != BreakerHalfOpen {
			t.Errorf("state = %s, want half_open", b.State())
		}
		if !b.Allow() {
			t.Fatal("trial not allowed after the cooldown")
		}
		if b.Allow() {
			t.Fatal("a second concurrent trial was allowed")
		}
		b.Record(true)
		if b.State() != BreakerOpen || b.Allow() {
			t.Fatalf("failed trial: state = %s", b.State())
		}
		now = now.Add(10 * time.Second)
		b.Allow()
		b.Record(false)
		if b.State() != BreakerClosed {
			t.Errorf("successful trial: state = %s", b.State())
		}
		// The window was reset: 19 fresh failures do not open it.
		record(b, 19, 0)
		if b.State() != BreakerClosed {
			t.Errorf("state = %s, want closed with a fresh window", b.State())
		}
	})

	t.Run("results arriving after it opened are ignored", func(t *testing.T) {
		b := newB()
		record(b, 20, 0)
		b.Record(false)
		if b.State() != BreakerOpen {
			t.Errorf("state = %s", b.State())
		}
	})

	t.Run("safe for concurrent use", func(t *testing.T) {
		b := DefaultBreaker()
		var wg sync.WaitGroup
		for g := 0; g < 8; g++ {
			wg.Add(1)
			go func(g int) {
				defer wg.Done()
				for i := 0; i < 500; i++ {
					if b.Allow() {
						b.Record(i%3 == g%3)
					}
					_ = b.State()
				}
			}(g)
		}
		wg.Wait()
	})
}

func TestPutContact(t *testing.T) {
	mock, url := newMock(t)
	c := New(url, "k")
	email := "bob@example.com"
	if err := c.PutContact(context.Background(), "tenant_acme", "usr bob", Contact{Email: &email}); err != nil {
		t.Fatal(err)
	}
	reqs := mock.RequestsTo("PUT", "/v1/tenants/tenant_acme/users/usr bob/contact")
	if len(reqs) != 1 {
		t.Fatalf("requests = %v", mock.Requests())
	}
	// All three fields, every time, null when unset.
	if got := string(reqs[0].Body); got != `{"email":"bob@example.com","slackUserId":null,"phone":null}` {
		t.Errorf("body = %s", got)
	}
	if reqs[0].Header.Get("Authorization") != "Bearer k" || reqs[0].Header.Get("Content-Type") != "application/json" {
		t.Errorf("headers = %v", reqs[0].Header)
	}
	if got, ok := mock.ContactOf("tenant_acme", "usr bob"); !ok || got.Email != email {
		t.Errorf("stored = %+v, %v", got, ok)
	}
	if err := c.PutContact(context.Background(), "default", "u", Contact{}); err == nil || Retryable(err) {
		t.Errorf("reserved tenant: %v", err)
	}
}

// TestLearningCalls is M11-01: the exact requests for submitting a learning
// suggestion, listing suggestions decoded, and reading feedback analytics.
func TestLearningCalls(t *testing.T) {
	mock, url := newMock(t)
	c := New(url, "k")
	ctx := context.Background()
	docs := "docs"

	id, err := c.SubmitLearningSuggestion(ctx, LearningSuggestion{TenantID: "tenant_acme",
		EventPattern:      &EventPattern{EventType: "task.comment_added", Label: &docs},
		CurrentAdjustment: 0, ProposedAdjustment: -10, SignalCount: 12, Rationale: "Comments on docs tasks are dismissed."})
	if err != nil || id == "" {
		t.Fatalf("SubmitLearningSuggestion = %q, %v", id, err)
	}
	sent := mock.RequestsTo("POST", "/v1/learning/suggestions")
	want := `{"tenantId":"tenant_acme","eventPattern":{"eventType":"task.comment_added","label":"docs"},` +
		`"currentAdjustment":0,"proposedAdjustment":-10,"signalCount":12,"rationale":"Comments on docs tasks are dismissed."}`
	if len(sent) != 1 || strings.TrimSpace(string(sent[0].Body)) != want {
		t.Fatalf("body:\n got %s\nwant %s", sent[0].Body, want)
	}
	// An unlabelled pattern sends label null, not nothing.
	if _, err := c.SubmitLearningSuggestion(ctx, LearningSuggestion{TenantID: "tenant_acme",
		EventPattern:       &EventPattern{EventType: "task.updated"},
		ProposedAdjustment: -5, SignalCount: 5, Rationale: "r"}); err != nil {
		t.Fatal(err)
	}
	sent = mock.RequestsTo("POST", "/v1/learning/suggestions")
	if body := string(sent[1].Body); !strings.Contains(body, `"eventPattern":{"eventType":"task.updated","label":null}`) ||
		strings.Contains(body, "ruleId") {
		t.Errorf("unlabelled body = %s", body)
	}
	// AgentPulse's limits are its to enforce; the client reports the 400.
	var se *StatusError
	if _, err := c.SubmitLearningSuggestion(ctx, LearningSuggestion{TenantID: "tenant_acme",
		EventPattern: &EventPattern{EventType: "task.updated"}, ProposedAdjustment: -25, SignalCount: 5, Rationale: "r"}); !errors.As(err, &se) ||
		se.Code != http.StatusBadRequest || Retryable(err) {
		t.Errorf("out of range: %v", err)
	}

	list, err := c.LearningSuggestions(ctx, "tenant_acme")
	if err != nil || len(list) != 2 || list[0].ID != id || list[0].Status != SuggestionPending ||
		list[0].Body.EventPattern == nil || *list[0].Body.EventPattern.Label != "docs" || list[0].Body.ProposedAdjustment != -10 {
		t.Fatalf("LearningSuggestions = %+v, %v", list, err)
	}
	if r := mock.Requests(); r[len(r)-1].Path != "/v1/learning/suggestions" || r[len(r)-1].Query != "tenantId=tenant_acme" {
		t.Errorf("list request = %s?%s", r[len(r)-1].Path, r[len(r)-1].Query)
	}

	// Feedback analytics: one notification on a docs task, dismissed.
	mock.SeedNotification("ntf_1", map[string]any{"tenantId": "tenant_acme", "userId": "usr_bob", "eventType": "task.updated",
		"payload": map[string]any{"taskId": "t1", "labels": []any{"docs"}}})
	if err := c.RecordFeedback(ctx, Feedback{NotificationID: "ntf_1", TenantID: "tenant_acme", UserID: "usr_bob", Signal: "dismissed"}); err != nil {
		t.Fatal(err)
	}
	since := time.Date(2026, 10, 23, 9, 30, 0, 0, time.FixedZone("x", 3600))
	a, err := c.FeedbackAnalytics(ctx, "tenant_acme", since)
	if err != nil {
		t.Fatal(err)
	}
	r := mock.Requests()[len(mock.Requests())-1]
	if r.Method != "GET" || r.Path != "/v1/analytics/feedback" || r.Query != "tenantId=tenant_acme&since=2026-10-23T08%3A30%3A00Z" {
		t.Errorf("analytics request = %s %s?%s", r.Method, r.Path, r.Query)
	}
	if !a.Since.Equal(since) || len(a.Groups) != 1 {
		t.Fatalf("analytics = %+v", a)
	}
	g := a.Groups[0]
	if g.EventType != "task.updated" || g.Label == nil || *g.Label != "docs" || g.Delivered != 1 || g.Dismissed != 1 || g.DistinctUsers != 1 {
		t.Errorf("group = %+v", g)
	}
}

// TestStatusErrorRetryAfter: a Retry-After header in seconds or as an HTTP
// date reaches StatusError.RetryAfter; a missing or bad header gives zero.
func TestStatusErrorRetryAfter(t *testing.T) {
	var header string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		if header != "" {
			w.Header().Set("Retry-After", header)
		}
		w.WriteHeader(http.StatusTooManyRequests)
	}))
	t.Cleanup(srv.Close)
	c := New(srv.URL, "k", WithBreaker(nil))
	body := json.RawMessage(`{"idempotencyKey":"k","tenantId":"t","userId":"u","eventType":"e","title":"x","body":"y"}`)

	for _, tc := range []struct {
		name, header string
		min, max     time.Duration
	}{
		{"seconds", "7", 7 * time.Second, 7 * time.Second},
		{"date", time.Now().Add(30 * time.Second).UTC().Format(http.TimeFormat), 25 * time.Second, 31 * time.Second},
		{"past date", time.Now().Add(-time.Minute).UTC().Format(http.TimeFormat), 0, 0},
		{"none", "", 0, 0},
		{"garbage", "soon", 0, 0},
		{"negative", "-5", 0, 0},
	} {
		header = tc.header
		var se *StatusError
		if err := c.Notify(context.Background(), body); !errors.As(err, &se) {
			t.Fatalf("%s: error = %v", tc.name, err)
		}
		if se.RetryAfter < tc.min || se.RetryAfter > tc.max {
			t.Errorf("%s: RetryAfter = %v, want %v to %v", tc.name, se.RetryAfter, tc.min, tc.max)
		}
	}
}
