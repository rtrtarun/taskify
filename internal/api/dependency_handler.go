package api

import (
	"net/http"

	"github.com/go-chi/chi/v5"
	"github.com/google/uuid"

	"github.com/rtrtarun/taskify/internal/domain"
)

// CodeDependencyCycle answers a link that would close a dependency cycle
// (milestones F4).
const CodeDependencyCycle = "dependency_cycle"

type taskDependenciesJSON struct {
	TaskID     uuid.UUID  `json:"task_id"`
	DependsOn  []taskJSON `json:"depends_on"`
	Dependents []taskJSON `json:"dependents"`
}

// listDependencies serves GET /tasks/{id}/dependencies.
func (h *handlers) listDependencies(w http.ResponseWriter, r *http.Request) {
	id, err := taskID(r)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	deps, err := h.tasks.Dependencies(r.Context(), identity(r).TenantID, id)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	out := taskDependenciesJSON{TaskID: deps.Task.ID, DependsOn: make([]taskJSON, 0, len(deps.DependsOn)), Dependents: make([]taskJSON, 0, len(deps.Dependents))}
	for _, t := range deps.DependsOn {
		out.DependsOn = append(out.DependsOn, toTaskJSON(t))
	}
	for _, t := range deps.Dependents {
		out.Dependents = append(out.Dependents, toTaskJSON(t))
	}
	writeJSON(w, http.StatusOK, out)
}

type linkDependencyRequest struct {
	DependsOn optional[string] `json:"depends_on"`
	Version   optional[int]    `json:"version"`
}

// linkDependency serves POST /tasks/{id}/dependencies: a person makes the
// task wait on depends_on. The version is required, as for an update.
func (h *handlers) linkDependency(w http.ResponseWriter, r *http.Request) {
	id, err := taskID(r)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	var req linkDependencyRequest
	if err := decodeJSON(w, r, &req); err != nil {
		h.fail(w, r, err)
		return
	}
	if !req.DependsOn.Set || req.DependsOn.Null || req.DependsOn.Value == "" {
		h.fail(w, r, newError(http.StatusUnprocessableEntity, CodeValidation, "depends_on is required: the ID of the task to wait on"))
		return
	}
	version, err := requiredVersion(r, req.Version)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	dependsOn, err := uuid.Parse(req.DependsOn.Value)
	if err != nil {
		// A malformed ID cannot name a task: answer as for an unknown one.
		h.fail(w, r, domain.ErrNotFound)
		return
	}
	task, err := h.tasks.LinkDependency(r.Context(), identity(r).TenantID, id, dependsOn, version)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	h.writeTask(w, http.StatusOK, task)
}

// unlinkDependency serves DELETE /tasks/{id}/dependencies/{depends_on}.
func (h *handlers) unlinkDependency(w http.ResponseWriter, r *http.Request) {
	id, err := taskID(r)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	dependsOn, err := uuid.Parse(chi.URLParam(r, "depends_on"))
	if err != nil {
		h.fail(w, r, domain.ErrNotFound)
		return
	}
	version, err := requiredVersion(r, optional[int]{})
	if err != nil {
		h.fail(w, r, err)
		return
	}
	task, err := h.tasks.UnlinkDependency(r.Context(), identity(r).TenantID, id, dependsOn, version)
	if err != nil {
		h.fail(w, r, err)
		return
	}
	h.writeTask(w, http.StatusOK, task)
}
