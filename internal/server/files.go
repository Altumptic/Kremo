package server

import (
	"net/http"
	"strconv"

	"github.com/Altumptic/Kremo/internal/proto"
)

// defaultFilesLimit is how many paths a request without a limit gets.
const defaultFilesLimit = 100

// handleGetWorkspaceFiles lists the project's files and folders, or searches
// them.
func (c *controllerV1) handleGetWorkspaceFiles(w http.ResponseWriter, r *http.Request) {
	params := r.URL.Query()
	limit := defaultFilesLimit
	if v := params.Get("limit"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 {
			jsonError(w, http.StatusBadRequest, "limit must be a positive integer")
			return
		}
		limit = min(n, proto.MaxListedFiles)
	}
	var files []string
	var err error
	if params.Has("folder") {
		files, err = c.backend.ListFolder(r.PathValue("id"), params.Get("dir"), params.Get("folder"), limit)
	} else {
		files, err = c.backend.ListFiles(r.Context(), r.PathValue("id"), params.Get("dir"), params.Get("query"), limit)
	}
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, files)
}

// handleGetWorkspaceFileContent returns the text of one of the project's
// files.
func (c *controllerV1) handleGetWorkspaceFileContent(w http.ResponseWriter, r *http.Request) {
	params := r.URL.Query()
	content, err := c.backend.ReadProjectFile(r.PathValue("id"), params.Get("dir"), params.Get("path"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, content)
}
