//go:build ignore

package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"

	"github.com/google/uuid"
	"github.com/spf13/cobra"

	"github.com/rtrtarun/taskify/pkg/client"
)

// conflictHint adds the next step to a version clash on a write.
func conflictHint(err error) error {
	var ee *exitError
	if errors.As(err, &ee) && ee.code == exitConflict {
		return fail(exitConflict, "%s. Nothing was changed; run the command again to apply it to the new version", ee.msg)
	}
	return err
}

// resolvePair resolves a task and the task it waits on, and reads the
// first's version for If-Match.
func (s *session) resolvePair(ctx context.Context, c *client.ClientWithResponses, args []string) (id, dependsOn uuid.UUID, ifMatch string, err error) {
	if id, err = s.resolveTaskID(ctx, c, args[0]); err != nil {
		return
	}
	if dependsOn, err = s.resolveTaskID(ctx, c, args[1]); err != nil {
		return
	}
	cur, err := c.GetTaskWithResponse(ctx, id, nil)
	if err = s.check(cur, err, http.StatusOK); err != nil {
		return
	}
	return id, dependsOn, fmt.Sprintf(`"%d"`, cur.JSON200.Version), nil
}

func (a *app) taskLink() *cobra.Command {
	return &cobra.Command{Use: "link <id> <depends-on>", Short: "Make a task wait on another task", Args: cobra.ExactArgs(2),
		Long: "Make the first task wait on the second. A task in todo becomes blocked until the second is completed or archived.\n" +
			"The server refuses a link that would close a cycle, and a link from a task to itself (exit 2).",
		RunE: a.api(func(ctx context.Context, s *session, c *client.ClientWithResponses, args []string) error {
			id, dependsOn, ifMatch, err := s.resolvePair(ctx, c, args)
			if err != nil {
				return err
			}
			resp, err := c.LinkTaskDependencyWithResponse(ctx, id, &client.LinkTaskDependencyParams{IfMatch: &ifMatch},
				client.LinkTaskDependencyJSONRequestBody{DependsOn: dependsOn})
			if err := s.check(resp, err, http.StatusOK); err != nil {
				return conflictHint(err)
			}
			t := resp.JSON200
			return a.print(result{raw: resp.Body, ids: []string{t.Id.String()}, table: func(w io.Writer) {
				_, _ = fmt.Fprintf(w, "task %s now waits on %s\n", shortID(id.String()), shortID(dependsOn.String()))
				taskCard(w, *t)
			}})
		})}
}

func (a *app) taskUnlink() *cobra.Command {
	return &cobra.Command{Use: "unlink <id> <depends-on>", Short: "Stop a task waiting on another task", Args: cobra.ExactArgs(2),
		Long: "Remove the link from the first task to the second. If no open dependency is left, a dependency block is lifted.",
		RunE: a.api(func(ctx context.Context, s *session, c *client.ClientWithResponses, args []string) error {
			id, dependsOn, ifMatch, err := s.resolvePair(ctx, c, args)
			if err != nil {
				return err
			}
			resp, err := c.UnlinkTaskDependencyWithResponse(ctx, id, dependsOn, &client.UnlinkTaskDependencyParams{IfMatch: &ifMatch})
			if err := s.check(resp, err, http.StatusOK); err != nil {
				return conflictHint(err)
			}
			t := resp.JSON200
			return a.print(result{raw: resp.Body, ids: []string{t.Id.String()}, table: func(w io.Writer) {
				_, _ = fmt.Fprintf(w, "task %s no longer waits on %s\n", shortID(id.String()), shortID(dependsOn.String()))
				taskCard(w, *t)
			}})
		})}
}
