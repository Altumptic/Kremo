package server

import (
	"net/http"

	"github.com/Altumptic/Kremo/internal/proto"
)

// handleGetWorkspaceGitBranch returns the current Git branch of the
// workspace's working directory.
//
//	@Summary		Get current Git branch
//	@Tags			git
//	@Param			id	path	string	true	"Workspace ID"
//	@Success		200	{object}	proto.GitBranchResponse
//	@Failure		404	{object}	proto.Error
//	@Failure		500	{object}	proto.Error
//	@Router			/workspaces/{id}/git/branch [get]
func (c *controllerV1) handleGetWorkspaceGitBranch(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	branch, err := c.backend.GitBranch(id)
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, proto.GitBranchResponse{Branch: branch})
}

// handleGetWorkspaceGitChanges lists what differs from the last commit.
func (c *controllerV1) handleGetWorkspaceGitChanges(w http.ResponseWriter, r *http.Request) {
	changes, err := c.backend.GitChanges(r.Context(), r.PathValue("id"), r.URL.Query().Get("dir"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, changes)
}

// handleGetWorkspaceGitDiff returns the diff of one changed file.
func (c *controllerV1) handleGetWorkspaceGitDiff(w http.ResponseWriter, r *http.Request) {
	params := r.URL.Query()
	diff, err := c.backend.GitDiff(r.Context(), r.PathValue("id"), params.Get("dir"), params.Get("path"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, diff)
}

// handleGetWorkspaceSessionChanges lists the files the agent changed in a
// session.
func (c *controllerV1) handleGetWorkspaceSessionChanges(w http.ResponseWriter, r *http.Request) {
	changes, err := c.backend.SessionChanges(r.Context(), r.PathValue("id"), r.PathValue("sid"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, changes)
}

// handleGetWorkspaceSessionDiff returns the diff of one file the agent changed
// in a session.
func (c *controllerV1) handleGetWorkspaceSessionDiff(w http.ResponseWriter, r *http.Request) {
	diff, err := c.backend.SessionDiff(r.Context(), r.PathValue("id"), r.PathValue("sid"), r.URL.Query().Get("path"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, diff)
}
