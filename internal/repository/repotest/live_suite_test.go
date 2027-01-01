package repotest

import (
	"context"
	"encoding/json"
	"sync/atomic"
	"testing"
	"time"

	"github.com/rtrtarun/taskify/internal/domain"
	"github.com/rtrtarun/taskify/internal/live"
	"github.com/rtrtarun/taskify/internal/repository/postgres"
)

// The triggers of migration 000011 and the listener that reads them
// (milestones F7). PostgreSQL only.
func TestLiveNotices(t *testing.T) {
	b := Postgres(t) // skips without DATABASE_URL
	seedWorkspace(t, b, tenant)

	notices := make(chan live.Event, 64)
	var connects atomic.Int32
	l := postgres.NewListener(b.DB, live.Channel)
	l.MaxBackoff = 200 * time.Millisecond
	runCtx, cancel := context.WithCancel(ctx)
	done := make(chan error, 1)
	go func() {
		done <- l.Run(runCtx, func() { connects.Add(1) }, func(p []byte) {
			e, err := live.Parse(p)
			if err != nil {
				t.Errorf("parse %s: %v", p, err)
				return
			}
			notices <- e
		})
	}()
	t.Cleanup(func() {
		cancel()
		if err := <-done; err != nil {
			t.Errorf("Run: %v", err)
		}
	})
	waitFor := func(what string, cond func() bool) {
		t.Helper()
		for deadline := time.Now().Add(5 * time.Second); !cond(); time.Sleep(10 * time.Millisecond) {
			if time.Now().After(deadline) {
				t.Fatalf("timed out waiting for %s", what)
			}
		}
	}
	waitFor("LISTEN", func() bool { return connects.Load() == 1 })

	next := func(name string) map[string]any {
		t.Helper()
		select {
		case e := <-notices:
			if e.Name != name || e.TenantID != tenant {
				t.Fatalf("notice %s for %s, want %s", e.Name, e.TenantID, name)
			}
			var d map[string]any
			_ = json.Unmarshal(e.Data, &d)
			return d
		case <-time.After(5 * time.Second):
			t.Fatalf("no %s notice", name)
			return nil
		}
	}
	none := func() {
		t.Helper()
		select {
		case e := <-notices:
			t.Fatalf("unexpected notice %s %s", e.Name, e.Data)
		case <-time.After(200 * time.Millisecond):
		}
	}

	task := newTask(t, tenant, nil)
	create(t, b, task)
	if d := next(live.EventTaskChanged); d["id"] != task.ID.String() || d["version"] != 1.0 || d["deleted"] != false {
		t.Errorf("insert = %v", d)
	}
	blocker := newTask(t, tenant, nil)
	create(t, b, blocker)
	next(live.EventTaskChanged)

	// An update that changes nothing sends nothing.
	if err := b.Tasks.Update(ctx, task, task.Version); err != nil {
		t.Fatal(err)
	}
	none()
	before := task.Version
	task.Title, task.Version = "Renamed", task.Version+1
	if err := b.Tasks.Update(ctx, task, before); err != nil {
		t.Fatal(err)
	}
	if d := next(live.EventTaskChanged); d["version"] != 2.0 {
		t.Errorf("update = %v", d)
	}

	// A comment notices its task; a link notices both ends.
	c, err := domain.NewSystemComment(task, "Hello", t0)
	if err != nil {
		t.Fatal(err)
	}
	if err := b.Comments.Create(ctx, c); err != nil {
		t.Fatal(err)
	}
	if d := next(live.EventTaskChanged); d["id"] != task.ID.String() {
		t.Errorf("comment = %v", d)
	}
	if _, err := b.Deps.Create(ctx, domain.Dependency{TenantID: tenant, TaskID: task.ID, DependsOnTaskID: blocker.ID, CreatedAt: t0}); err != nil {
		t.Fatal(err)
	}
	got := map[any]bool{next(live.EventTaskChanged)["id"]: true, next(live.EventTaskChanged)["id"]: true}
	if !got[task.ID.String()] || !got[blocker.ID.String()] {
		t.Errorf("link noticed %v", got)
	}
	if deleted, err := b.Deps.Delete(ctx, tenant, task.ID, blocker.ID); err != nil || !deleted {
		t.Fatalf("delete link: %v %v", deleted, err)
	}
	next(live.EventTaskChanged)
	next(live.EventTaskChanged)

	// Agent jobs: a new job, and a change of status.
	j := newJob(t, task, domain.AgentTriage, t0)
	insertJob(t, b, j)
	if d := next(live.EventAgentJobChange); d["id"] != j.ID.String() || d["task_id"] != task.ID.String() || d["status"] != "pending" || d["agent_type"] != "triage" {
		t.Errorf("job = %v", d)
	}
	brief := newJob(t, nil, domain.AgentDigest, t0)
	brief.InputContext = json.RawMessage(`{"user_id": "usr_ann"}`)
	insertJob(t, b, brief)
	select {
	case e := <-notices:
		if !e.VisibleTo(live.Viewer{TenantID: tenant, UserID: "usr_ann"}) || e.VisibleTo(live.Viewer{TenantID: tenant, UserID: "usr_bob"}) {
			t.Errorf("a brief's notice is visible to the wrong people: %s", e.Data)
		}
	case <-time.After(5 * time.Second):
		t.Fatal("no notice for the brief")
	}

	// The listener connects again after the database drops it.
	if _, err := b.DB.Pool.Exec(ctx, `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
		WHERE datname = current_database() AND query LIKE 'LISTEN%' AND pid <> pg_backend_pid()`); err != nil {
		t.Fatal(err)
	}
	waitFor("LISTEN again", func() bool { return connects.Load() >= 2 })
	after := newTask(t, tenant, nil)
	create(t, b, after)
	if d := next(live.EventTaskChanged); d["id"] != after.ID.String() {
		t.Errorf("after the reconnection = %v", d)
	}

	// A permanent delete says so.
	if err := b.Tasks.Delete(ctx, tenant, after.ID); err != nil {
		t.Fatal(err)
	}
	if d := next(live.EventTaskChanged); d["deleted"] != true {
		t.Errorf("delete = %v", d)
	}
}
