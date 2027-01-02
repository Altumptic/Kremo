package backend

import (
	"context"

	"github.com/Altumptic/Iskro/internal/memory"
)

// Memory returns what the agent remembers in a workspace.
func (b *Backend) Memory(workspaceID string) (memory.Notes, error) {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return memory.Notes{}, err
	}
	return memory.Load(ws.Cfg.Config().Options.DataDirectory)
}

// ForgetNote removes one of the notes.
func (b *Backend) ForgetNote(ctx context.Context, workspaceID string, scope memory.Scope, note string) error {
	ws, err := b.GetWorkspace(workspaceID)
	if err != nil {
		return err
	}
	return memory.Forget(ctx, scope, ws.Cfg.Config().Options.DataDirectory, note)
}
