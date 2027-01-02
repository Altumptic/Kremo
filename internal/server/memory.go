package server

import (
	"net/http"

	"github.com/Altumptic/Iskro/internal/memory"
	"github.com/Altumptic/Iskro/internal/proto"
)

// handleGetWorkspaceMemory returns what the agent remembers.
func (c *controllerV1) handleGetWorkspaceMemory(w http.ResponseWriter, r *http.Request) {
	notes, err := c.backend.Memory(r.PathValue("id"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, notes)
}

// handlePostWorkspaceMemoryForget removes one note.
func (c *controllerV1) handlePostWorkspaceMemoryForget(w http.ResponseWriter, r *http.Request) {
	req, ok := decodeJSON[proto.MemoryNote](c, w, r)
	if !ok {
		return
	}
	if err := c.backend.ForgetNote(r.Context(), r.PathValue("id"), memory.Scope(req.Scope), req.Note); err != nil {
		c.handleError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusOK)
}
