package tools

import (
	"context"
	_ "embed"
	"errors"

	"charm.land/fantasy"
	"github.com/Altumptic/Iskro/internal/memory"
	"github.com/Altumptic/Iskro/internal/permission"
	"github.com/Altumptic/Iskro/internal/redact"
)

// MemoryToolName is the name of the tool that keeps notes between chats.
const MemoryToolName = "memory"

//go:embed memory.md
var memoryDescription string

// MemoryParams are what the model asks the memory for.
type MemoryParams struct {
	Action string `json:"action" description:"save or forget"`
	Note   string `json:"note" description:"The fact, or the exact note to forget"`
	Scope  string `json:"scope,omitempty" description:"user (applies everywhere) or project (default)"`
}

// NewMemoryTool keeps notes for the chats to come. The project's are in
// dataDir.
func NewMemoryTool(permissions permission.Service, workingDir, dataDir string) fantasy.AgentTool {
	return fantasy.NewAgentTool(
		MemoryToolName,
		memoryDescription,
		func(ctx context.Context, params MemoryParams, call fantasy.ToolCall) (fantasy.ToolResponse, error) {
			scope := memory.Scope(params.Scope)
			if scope == "" {
				scope = memory.Project
			}
			if params.Action != "save" && params.Action != "forget" {
				return fantasy.NewTextErrorResponse(`action must be "save" or "forget"`), nil
			}
			if params.Action == "save" && redact.Hide(redact.WithEnabled(ctx, true), params.Note) != params.Note {
				return fantasy.NewTextErrorResponse("This note has a secret in it, which the memory must not keep."), nil
			}
			description := "Remember for later chats: " + params.Note
			if params.Action == "forget" {
				description = "Forget: " + params.Note
			}
			granted, err := permissions.Request(ctx, permission.CreatePermissionRequest{
				SessionID:   GetSessionFromContext(ctx),
				Path:        workingDir,
				ToolCallID:  call.ID,
				ToolName:    MemoryToolName,
				Action:      params.Action,
				Routine:     true,
				Description: description,
				Params:      params,
			})
			if err != nil {
				return fantasy.ToolResponse{}, err
			}
			if !granted {
				return NewPermissionDeniedResponse(), nil
			}
			if params.Action == "save" {
				err = memory.Save(ctx, scope, dataDir, params.Note)
			} else {
				err = memory.Forget(ctx, scope, dataDir, params.Note)
			}
			if errors.Is(err, context.Canceled) {
				return fantasy.ToolResponse{}, err
			}
			if err != nil {
				return fantasy.NewTextErrorResponse("The memory did not change: " + err.Error()), nil
			}
			if params.Action == "save" {
				return fantasy.NewTextResponse("Remembered."), nil
			}
			return fantasy.NewTextResponse("Forgotten."), nil
		},
	)
}
