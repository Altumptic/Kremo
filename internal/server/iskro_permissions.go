package server

import (
	"net/http"
	"slices"

	"github.com/Altumptic/Iskro/internal/agent/tools"
	"github.com/Altumptic/Iskro/internal/config"
)

// IskroPermissions says what the agent does without asking first.
type IskroPermissions struct {
	// Edit is about changing files, wherever they are.
	Edit bool `json:"edit"`
	// Read is about looking at files outside the project.
	Read bool `json:"read"`
	// Web is about reading pages and searching.
	Web bool `json:"web"`
}

var (
	editTools = []string{tools.EditToolName, tools.MultiEditToolName, tools.WriteToolName, tools.RenameToolName, tools.ReplaceSymbolToolName}
	readTools = []string{tools.ViewToolName, tools.LSToolName, tools.GlobToolName, tools.GrepToolName}
	webTools  = []string{tools.FetchToolName, tools.AgenticFetchToolName, tools.WebFetchToolName, tools.WebSearchToolName}
)

func permissionsOf(cfg *config.Config) IskroPermissions {
	allows := func(names []string) bool {
		return cfg.Permissions != nil && !slices.ContainsFunc(names, func(name string) bool {
			return !slices.Contains(cfg.Permissions.AllowedTools, name)
		})
	}
	return IskroPermissions{Edit: allows(editTools), Read: allows(readTools), Web: allows(webTools)}
}

func (c *controllerV1) handleGetIskroPermissions(w http.ResponseWriter, r *http.Request) {
	ws, err := c.backend.GetWorkspace(r.PathValue("id"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, permissionsOf(ws.Cfg.Config()))
}

func (c *controllerV1) handlePutIskroPermissions(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	want, ok := decodeJSON[IskroPermissions](c, w, r)
	if !ok {
		return
	}
	ws, err := c.backend.GetWorkspace(id)
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	now := permissionsOf(ws.Cfg.Config())
	for _, group := range []struct {
		names     []string
		now, want bool
	}{{editTools, now.Edit, want.Edit}, {readTools, now.Read, want.Read}, {webTools, now.Web, want.Web}} {
		if group.now == group.want {
			continue
		}
		if err := c.backend.AllowTools(id, group.names, group.want); err != nil {
			c.handleError(w, r, err)
			return
		}
	}
	jsonEncode(w, permissionsOf(ws.Cfg.Config()))
}
