package api

import (
	"testing"

	"github.com/google/uuid"
)

// Dependency links made by hand (milestones F4).

func TestLinkAndUnlinkDependency(t *testing.T) {
	e := newEnv(t)
	blocker := e.createTask(map[string]any{"title": "Get the budget"})
	task := e.createTask(map[string]any{"title": "Book the venue"})
	bid, tid := blocker["id"].(string), task["id"].(string)
	path := "/api/v1/tasks/" + tid + "/dependencies"

	r := e.do(req{method: "POST", path: path, headers: map[string]string{"If-Match": `"1"`}, body: map[string]any{"depends_on": bid}})
	if r.status != 200 || r.json["status"] != "blocked" || r.json["blocked_reason"] != "dependency" ||
		r.json["version"] != 2.0 || r.header.Get("ETag") != `"2"` {
		t.Fatalf("link: %d %s", r.status, r.raw)
	}
	if ev := e.outboxEvents(tid); len(ev) == 0 || ev[len(ev)-1] != "task.blocked" {
		t.Errorf("events = %v", ev)
	}

	r = e.do(req{method: "GET", path: path})
	up, _ := r.json["depends_on"].([]any)
	if r.status != 200 || r.json["task_id"] != tid || len(up) != 1 || up[0].(map[string]any)["id"] != bid ||
		len(r.json["dependents"].([]any)) != 0 {
		t.Fatalf("list: %d %s", r.status, r.raw)
	}
	r = e.do(req{method: "GET", path: "/api/v1/tasks/" + bid + "/dependencies"})
	if down, _ := r.json["dependents"].([]any); len(down) != 1 || down[0].(map[string]any)["id"] != tid {
		t.Errorf("the upstream task's list: %s", r.raw)
	}

	for name, tc := range map[string]struct {
		path    string
		headers map[string]string
		body    any
		status  int
		code    string
	}{
		"cycle":          {"/api/v1/tasks/" + bid + "/dependencies", nil, map[string]any{"depends_on": tid, "version": 1}, 409, CodeDependencyCycle},
		"self":           {path, nil, map[string]any{"depends_on": tid, "version": 2}, 422, CodeValidation},
		"stale":          {path, nil, map[string]any{"depends_on": bid, "version": 1}, 409, CodeVersionConflict},
		"no version":     {path, nil, map[string]any{"depends_on": bid}, 428, CodeVersionRequired},
		"no depends_on":  {path, nil, map[string]any{"version": 2}, 422, CodeValidation},
		"unknown task":   {path, nil, map[string]any{"depends_on": uuid.NewString(), "version": 2}, 404, CodeNotFound},
		"malformed ID":   {path, nil, map[string]any{"depends_on": "nope", "version": 2}, 404, CodeNotFound},
		"unknown field":  {path, nil, map[string]any{"depends_on": bid, "version": 2, "x": 1}, 400, CodeInvalidRequest},
		"zero version":   {path, nil, map[string]any{"depends_on": bid, "version": 0}, 400, CodeInvalidRequest},
		"no such parent": {"/api/v1/tasks/" + uuid.NewString() + "/dependencies", nil, map[string]any{"depends_on": bid, "version": 1}, 404, CodeNotFound},
	} {
		r := e.do(req{method: "POST", path: tc.path, headers: tc.headers, body: tc.body})
		if r.status != tc.status || r.errCode() != tc.code {
			t.Errorf("%s: %d %s", name, r.status, r.raw)
		}
	}
	if r := e.do(req{method: "POST", path: path, as: "other-tenant", body: map[string]any{"depends_on": bid, "version": 2}}); r.status != 404 {
		t.Errorf("another tenant links: %d %s", r.status, r.raw)
	}
	if r := e.do(req{method: "GET", path: path, as: "other-tenant"}); r.status != 404 {
		t.Errorf("another tenant lists: %d %s", r.status, r.raw)
	}
	// A task ID that is not a UUID names no task, on each route.
	for _, m := range []req{
		{method: "GET", path: "/api/v1/tasks/nope/dependencies"},
		{method: "POST", path: "/api/v1/tasks/nope/dependencies", body: map[string]any{"depends_on": bid, "version": 1}},
		{method: "DELETE", path: "/api/v1/tasks/nope/dependencies/" + bid, headers: map[string]string{"If-Match": "1"}},
	} {
		if r := e.do(m); r.status != 404 || r.errCode() != CodeNotFound {
			t.Errorf("%s with a malformed task ID: %d %s", m.method, r.status, r.raw)
		}
	}
	if r := e.do(req{method: "GET", path: path, as: "none"}); r.status != 401 {
		t.Errorf("no credentials: %d", r.status)
	}

	del := path + "/" + bid
	for name, tc := range map[string]struct {
		path    string
		headers map[string]string
		status  int
		code    string
	}{
		"no version":   {del, nil, 428, CodeVersionRequired},
		"stale":        {del, map[string]string{"If-Match": "1"}, 409, CodeVersionConflict},
		"malformed ID": {path + "/nope", map[string]string{"If-Match": "2"}, 404, CodeNotFound},
		"unknown ID":   {path + "/" + uuid.NewString(), map[string]string{"If-Match": "2"}, 404, CodeNotFound},
	} {
		r := e.do(req{method: "DELETE", path: tc.path, headers: tc.headers})
		if r.status != tc.status || r.errCode() != tc.code {
			t.Errorf("unlink %s: %d %s", name, r.status, r.raw)
		}
	}
	if r := e.do(req{method: "DELETE", path: del, as: "other-tenant", headers: map[string]string{"If-Match": "2"}}); r.status != 404 {
		t.Errorf("another tenant unlinks: %d %s", r.status, r.raw)
	}

	r = e.do(req{method: "DELETE", path: del, headers: map[string]string{"If-Match": `"2"`}})
	if r.status != 200 || r.json["status"] != "todo" || r.json["version"] != 3.0 {
		t.Fatalf("unlink: %d %s", r.status, r.raw)
	}
	if ev := e.outboxEvents(tid); ev[len(ev)-1] != "task.unblocked" {
		t.Errorf("events = %v", ev)
	}
	// No link is left: a second unlink changes nothing.
	if r := e.do(req{method: "DELETE", path: del, headers: map[string]string{"If-Match": "3"}}); r.status != 200 || r.json["version"] != 3.0 {
		t.Errorf("second unlink: %d %s", r.status, r.raw)
	}
	if r := e.do(req{method: "GET", path: path}); len(r.json["depends_on"].([]any)) != 0 {
		t.Errorf("list after unlink: %s", r.raw)
	}
}
