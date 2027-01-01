package service

import (
	"errors"
	"slices"
	"strings"
	"testing"

	"github.com/google/uuid"

	"github.com/rtrtarun/taskify/internal/domain"
)

func TestLinkDependencyChecksTheVersion(t *testing.T) {
	each(t, func(t *testing.T, f *fixture) {
		blocker := f.unassigned(t, "Budget")
		dep := f.create(t, func(in *domain.NewTaskInput) { in.Watchers = nil })

		_, err := f.svc.LinkDependency(ctx, tenant, dep.ID, blocker.ID, dep.Version+1)
		var vc *VersionConflictError
		if !errors.As(err, &vc) || vc.Current != dep.Version {
			t.Fatalf("stale version: error = %v", err)
		}
		if blockers, _ := f.b.Deps.ListBlockers(ctx, tenant, dep.ID); len(blockers) != 0 {
			t.Errorf("a stale link was stored: %v", blockers)
		}

		got, err := f.svc.LinkDependency(ctx, tenant, dep.ID, blocker.ID, dep.Version)
		if err != nil {
			t.Fatal(err)
		}
		// The same system block as an agent's link: a quiet task.blocked.
		if got.Status != domain.StatusBlocked || *got.BlockedReason != domain.BlockedDependency {
			t.Fatalf("dependent = %s", got.Status)
		}
		ns := f.notifications(t, dep.ID)
		if last := ns[len(ns)-1]; last.EventType != domain.EventTaskBlocked || last.Payload["actorKind"] != "system" {
			t.Errorf("last notification = %+v", last)
		}

		if _, err := f.svc.LinkDependency(ctx, tenant, dep.ID, dep.ID, got.Version); !errors.Is(err, domain.ErrValidation) || errors.Is(err, ErrDependencyCycle) {
			t.Errorf("self-link: error = %v", err)
		}
		if _, err := f.svc.LinkDependency(ctx, tenant, blocker.ID, dep.ID, blocker.Version); !errors.Is(err, ErrDependencyCycle) {
			t.Errorf("cycle: error = %v", err)
		}
		if _, err := f.svc.LinkDependency(ctx, tenant, dep.ID, uuid.New(), got.Version); !errors.Is(err, domain.ErrNotFound) {
			t.Errorf("unknown upstream task: error = %v", err)
		}
	})
}

func TestUnlinkDependencyLiftsTheLastBlock(t *testing.T) {
	each(t, func(t *testing.T, f *fixture) {
		b1, b2 := f.unassigned(t, "First"), f.unassigned(t, "Second")
		dep := f.create(t, func(in *domain.NewTaskInput) { in.Watchers = nil })
		f.link(t, dep, b1)
		dep = f.link(t, dep, b2)
		skip := len(f.notifications(t, dep.ID))

		// One open link is left: the block stays.
		dep, err := f.svc.UnlinkDependency(ctx, tenant, dep.ID, b1.ID, dep.Version)
		if err != nil {
			t.Fatal(err)
		}
		if dep.Status != domain.StatusBlocked || len(f.eventTypes(t, dep.ID, skip)) != 0 {
			t.Fatalf("after the first unlink: %s, events %v", dep.Status, f.eventTypes(t, dep.ID, skip))
		}
		blockers, _ := f.b.Deps.ListBlockers(ctx, tenant, dep.ID)
		if !slices.Equal(blockers, []uuid.UUID{b2.ID}) {
			t.Errorf("blockers = %v", blockers)
		}

		_, err = f.svc.UnlinkDependency(ctx, tenant, dep.ID, b2.ID, dep.Version-1)
		var vc *VersionConflictError
		if !errors.As(err, &vc) || vc.Current != dep.Version {
			t.Fatalf("stale version: error = %v", err)
		}

		got, err := f.svc.UnlinkDependency(ctx, tenant, dep.ID, b2.ID, dep.Version)
		if err != nil {
			t.Fatal(err)
		}
		if got.Status != domain.StatusTodo || got.BlockedReason != nil || got.Version != dep.Version+1 {
			t.Fatalf("after the last unlink: %s v%d", got.Status, got.Version)
		}
		ns := f.notifications(t, dep.ID)[skip:]
		if len(ns) != 1 || ns[0].EventType != domain.EventTaskUnblocked {
			t.Fatalf("events = %v", f.eventTypes(t, dep.ID, skip))
		}
		if !strings.Contains(ns[0].Body, "no longer waits on") || ns[0].Payload["blockerTaskId"] != b2.ID.String() {
			t.Errorf("unblocked = %q %v", ns[0].Body, ns[0].Payload)
		}

		// A link that is not there: nothing changes.
		again, err := f.svc.UnlinkDependency(ctx, tenant, dep.ID, b2.ID, got.Version)
		if err != nil || again.Version != got.Version {
			t.Errorf("a second unlink: v%d, %v", again.Version, err)
		}
	})
}

func TestUnlinkDependencyKeepsAManualBlock(t *testing.T) {
	each(t, func(t *testing.T, f *fixture) {
		blocker := f.unassigned(t, "Blocker")
		dep := f.unassigned(t, "Manual")
		dep = f.setStatus(t, dep, domain.StatusBlocked)
		dep = f.link(t, dep, blocker)
		skip := len(f.notifications(t, dep.ID))
		got, err := f.svc.UnlinkDependency(ctx, tenant, dep.ID, blocker.ID, dep.Version)
		if err != nil {
			t.Fatal(err)
		}
		if got.Status != domain.StatusBlocked || *got.BlockedReason != domain.BlockedManual || got.Version != dep.Version {
			t.Errorf("a manual block changed: %s v%d", got.Status, got.Version)
		}
		if ev := f.eventTypes(t, dep.ID, skip); len(ev) != 0 {
			t.Errorf("events = %v", ev)
		}
	})
}

func TestUnlinkDependencyAcrossTenants(t *testing.T) {
	each(t, func(t *testing.T, f *fixture) {
		if _, err := f.svc.CreateWorkspace(ctx, "tenant_other", "ws_core", "Other"); err != nil {
			t.Fatal(err)
		}
		mine := f.unassigned(t, "Mine")
		theirs, err := f.svc.CreateTask(ctx, alice, domain.NewTaskInput{TenantID: "tenant_other", WorkspaceID: "ws_core", Title: "Theirs"})
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.svc.UnlinkDependency(ctx, tenant, mine.ID, theirs.ID, mine.Version); !errors.Is(err, domain.ErrNotFound) {
			t.Errorf("unlink from another tenant's task: error = %v", err)
		}
		if _, err := f.svc.UnlinkDependency(ctx, tenant, theirs.ID, mine.ID, theirs.Version); !errors.Is(err, domain.ErrNotFound) {
			t.Errorf("unlink of another tenant's task: error = %v", err)
		}
		if _, err := f.svc.Dependencies(ctx, tenant, theirs.ID); !errors.Is(err, domain.ErrNotFound) {
			t.Errorf("dependencies of another tenant's task: error = %v", err)
		}
	})
}

func TestDependenciesListsBothDirections(t *testing.T) {
	each(t, func(t *testing.T, f *fixture) {
		up, mid, down := f.unassigned(t, "Up"), f.unassigned(t, "Mid"), f.unassigned(t, "Down")
		f.setStatus(t, up, domain.StatusCompleted)
		f.link(t, mid, up)
		f.link(t, down, mid)

		got, err := f.svc.Dependencies(ctx, tenant, mid.ID)
		if err != nil {
			t.Fatal(err)
		}
		if got.Task.ID != mid.ID || len(got.DependsOn) != 1 || got.DependsOn[0].ID != up.ID ||
			got.DependsOn[0].Status != domain.StatusCompleted || len(got.Dependents) != 1 || got.Dependents[0].ID != down.ID {
			t.Errorf("dependencies = %+v", got)
		}
		lone, err := f.svc.Dependencies(ctx, tenant, f.unassigned(t, "Lone").ID)
		if err != nil || len(lone.DependsOn) != 0 || len(lone.Dependents) != 0 {
			t.Errorf("a task with no links: %+v, %v", lone, err)
		}
	})
}

// A person's unlink and the blocker's completion at once: whichever runs
// second finds the task as the first left it, and the task ends todo.
func TestUnlinkRacesCompletion(t *testing.T) {
	each(t, func(t *testing.T, f *fixture) {
		for i := range 10 {
			blocker := f.unassigned(t, "Blocker")
			dep := f.link(t, f.unassigned(t, "Dep"), blocker)
			errs := make(chan error, 2)
			go func() {
				_, err := f.svc.UnlinkDependency(ctx, tenant, dep.ID, blocker.ID, dep.Version)
				errs <- err
			}()
			go func() {
				s := domain.StatusCompleted
				_, err := f.svc.UpdateTask(ctx, alice, tenant, blocker.ID, blocker.Version, domain.Patch{Status: &s})
				errs <- err
			}()
			for range 2 {
				var vc *VersionConflictError
				if err := <-errs; err != nil && !errors.As(err, &vc) {
					t.Errorf("race %d: %v", i, err)
				}
			}
			if got := f.get(t, dep.ID); got.Status != domain.StatusTodo {
				t.Errorf("race %d: dependent is %s", i, got.Status)
			}
		}
	})
}
