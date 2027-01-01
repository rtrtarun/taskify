package app

import (
	"context"
	"fmt"
	"io"
	"log/slog"
	"testing"
	"time"

	"github.com/google/uuid"

	"github.com/rtrtarun/taskify/internal/config"
	"github.com/rtrtarun/taskify/internal/live"
	"github.com/rtrtarun/taskify/internal/repository/postgres"
)

// lazyDB returns a pool for an address where nothing listens. The pool
// connects lazily, so no database is needed to assemble.
func lazyDB(t *testing.T) (*postgres.DB, config.Config, *slog.Logger) {
	t.Helper()
	db, err := postgres.Open(context.Background(), "postgres://u:p@127.0.0.1:1/taskify?sslmode=disable")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(db.Close)
	cfg := config.Config{
		Env: config.EnvDevelopment, PublicBaseURL: "https://t", AgentPulseBaseURL: "http://ap",
		JWTAlgorithm: config.JWTAlgHS256, RateLimitRPS: 1, RateLimitBurst: 1, AgentPulseWebhookSecret: "whsec",
	}
	return db, cfg, slog.New(slog.NewTextHandler(io.Discard, nil))
}

func TestAgentRuntimeOnlyWhenEnabled(t *testing.T) {
	db, cfg, logger := lazyDB(t)

	off, err := NewWithDB(db, cfg, logger, "test")
	if err != nil {
		t.Fatal(err)
	}
	if off.AgentsRunning() {
		t.Error("the agent runtime is built although AGENTS_ENABLED is false")
	}

	cfg.AgentsEnabled, cfg.LLMBaseURL, cfg.LLMModel = true, "http://ollama:11434/v1", "qwen2.5-coder:7b"
	on, err := NewWithDB(db, cfg, logger, "test")
	if err != nil {
		t.Fatal(err)
	}
	if !on.AgentsRunning() {
		t.Error("the agent runtime is missing although AGENTS_ENABLED is true")
	}
}

func TestLiveNoticesReachTheHub(t *testing.T) {
	db, cfg, logger := lazyDB(t)
	a, err := NewWithDB(db, cfg, logger, "test")
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	sub := a.hub.Subscribe(live.Viewer{TenantID: "t1", UserID: "u1"}, "s1")

	a.liveNotice(ctx, []byte(`{`)) // a bad notice is logged and dropped
	id := uuid.New()
	a.liveNotice(ctx, fmt.Appendf(nil, `{"kind":"task","tenant_id":"t1","id":%q,"version":2}`, id))
	select {
	case e := <-sub.Events():
		if e.Name != live.EventTaskChanged {
			t.Errorf("event = %+v", e)
		}
	case <-time.After(time.Second):
		t.Fatal("the notice did not reach the stream")
	}

	// The first connection keeps the streams; a later one ends them, because
	// notices were lost while no connection listened.
	connected := a.liveConnected()
	connected()
	select {
	case <-sub.Done():
		t.Fatal("the first connection ended the stream")
	default:
	}
	connected()
	select {
	case <-sub.Done():
		if sub.Reason() != live.ReasonLagging {
			t.Errorf("reason = %q", sub.Reason())
		}
	case <-time.After(time.Second):
		t.Fatal("a new connection did not end the stream")
	}

	// runLive keeps trying the database until ctx ends, then closes the hub.
	other := a.hub.Subscribe(live.Viewer{TenantID: "t1", UserID: "u1"}, "s2")
	runCtx, cancel := context.WithTimeout(ctx, 300*time.Millisecond)
	defer cancel()
	if err := a.runLive(runCtx); err != nil {
		t.Errorf("runLive: %v", err)
	}
	select {
	case <-other.Done():
	case <-time.After(time.Second):
		t.Fatal("runLive did not close the open streams")
	}
}
