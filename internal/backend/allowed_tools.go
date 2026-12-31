package backend

import (
	"slices"

	"github.com/Altumptic/Kremo/internal/app"
	"github.com/Altumptic/Kremo/internal/config"
)

// AllowTools lets the given tools run without asking, or asks for them
// again, in every workspace and from now on. Whatever else is allowed stays.
func (b *Backend) AllowTools(workspaceID string, tools []string, allow bool) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	allowed := slices.DeleteFunc(ws.Cfg.AllowedTools(config.ScopeGlobal), func(tool string) bool {
		return slices.Contains(tools, tool)
	})
	if allow {
		allowed = append(allowed, tools...)
	}
	if allowed == nil {
		allowed = []string{}
	}
	if err := ws.Cfg.SetConfigField(config.ScopeGlobal, "permissions.allowed_tools", allowed); err != nil {
		return err
	}
	for _, other := range b.workspaces.Seq2() {
		if other != ws {
			// It keeps asking about what its config still says until then.
			if err := other.Cfg.ReloadFromDisk(b.ctx); err != nil {
				return err
			}
		}
		if other.App != nil {
			other.Permissions.SetAllowedTools(app.AllowedTools(other.Cfg.Config()))
		}
		publishConfigChanged(other)
	}
	return nil
}
