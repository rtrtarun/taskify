//go:build ignore

package main

import (
	"strings"
	"testing"
)

func TestTaskLinkAndUnlink(t *testing.T) {
	c, _ := local(t)
	blocker := c.add("Get the budget")
	task := c.add("Book the venue")

	out := c.ok("task", "link", task[:8], blocker[:8])
	if !strings.Contains(out, "now waits on") || field(out, "status") != "blocked" || field(out, "blocked") != "dependency" {
		t.Errorf("link: %s", out)
	}
	// The reverse link closes a cycle: the server refuses it and the CLI
	// exits with the usage code.
	code, _, errb := c.run("task", "link", blocker, task)
	if code != exitUsage || !strings.Contains(errb, "cycle") {
		t.Errorf("cycle: exit %d, %q", code, errb)
	}
	if code, _, errb := c.run("task", "link", task, task); code != exitUsage {
		t.Errorf("self-link: exit %d, %q", code, errb)
	}
	if code, _, _ := c.run("task", "link", task); code != exitUsage {
		t.Errorf("one argument: exit %d", code)
	}
	if code, _, _ := c.run("task", "link", task, "ffffffff"); code != exitNotFound {
		t.Errorf("unknown upstream task: exit %d", code)
	}

	out = c.ok("task", "unlink", task, blocker)
	if !strings.Contains(out, "no longer waits on") || field(out, "status") != "todo" {
		t.Errorf("unlink: %s", out)
	}
	// A second unlink finds no link and changes nothing.
	if out := c.ok("task", "unlink", task, blocker); field(out, "status") != "todo" {
		t.Errorf("second unlink: %s", out)
	}
}
