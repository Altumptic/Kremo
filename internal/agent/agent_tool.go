package agent

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"slices"
	"strings"

	"charm.land/fantasy"
	"golang.org/x/sync/errgroup"

	"github.com/Altumptic/Kremo/internal/agent/prompt"
	"github.com/Altumptic/Kremo/internal/agent/tools"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/subagents"
)

//go:embed templates/agent_tool.md
var agentToolDescription string

type AgentParams struct {
	Prompt string `json:"prompt" description:"Self-contained task brief"`
	Access string `json:"access,omitempty" description:"read (default) or write"`
	Agent  string `json:"agent,omitempty" description:"Name of one of the user's own agents, if any are listed"`
}

const (
	AgentToolName = "agent"

	accessRead  = "read"
	accessWrite = "write"
)

// writeAgentConfig derives the read-write variant of the task agent: the same
// agent, given the coder's tools. Subagents never get the delegation tools;
// effectiveToolNames strips them.
func writeAgentConfig(cfg *config.Config) config.Agent {
	task := cfg.Agents[config.AgentTask]
	if coder, ok := cfg.Agents[config.AgentCoder]; ok {
		task.AllowedTools = slices.Clone(coder.AllowedTools)
	}
	return task
}

// accessOrRead defaults an unset access level to read-only.
func accessOrRead(access string) string {
	if access == "" {
		return accessRead
	}
	return access
}

// readOnlyParent reports whether a parent agent may only delegate to
// read-only subagents. Plan mode promises it cannot change files or run
// commands, and that promise has to cover the work it hands off as well as
// the work it does itself, so its subagents get neither the editing tools
// nor bash.
func readOnlyParent(parentAgentID string) bool {
	return parentAgentID == config.AgentPlan
}

// resolveSubAgent picks the subagent variant for a requested access level,
// returning a message for the model when there is no such variant.
func resolveSubAgent(agents map[string]SessionAgent, access string, readOnly bool) (SessionAgent, string) {
	access = accessOrRead(access)
	if agent, ok := agents[access]; ok {
		return agent, ""
	}
	if readOnly && access == accessWrite {
		return nil, `plan mode subagents are read-only; omit access or pass "read"`
	}
	return nil, `access must be "read" or "write"`
}

// taskAgents builds the variants of the task subagent. Both the synchronous
// agent tool and the detached dispatch tool draw from these. A read-only
// parent gets only the read variant, without bash, so the write one is never
// built rather than built and withheld.
func (c *coordinator) taskAgents(ctx context.Context, readOnly bool) (map[string]SessionAgent, error) {
	if _, ok := c.cfg.Config().Agents[config.AgentTask]; !ok {
		return nil, errors.New("task agent not configured")
	}
	accesses := []string{accessRead, accessWrite}
	if readOnly {
		accesses = accesses[:1]
	}

	// The variants share a readiness group of their own and are fully set
	// up before this returns. This runs on every turn, concurrently with
	// other runs waiting on the coordinator's group, so joining that group
	// would race its Wait.
	var ready errgroup.Group
	agents := map[string]SessionAgent{}
	for _, access := range accesses {
		agentCfg, canWrite := c.taskAgentConfig(access, readOnly)
		agent, err := c.buildTaskAgent(ctx, &ready, agentCfg, canWrite, nil)
		if err != nil {
			return nil, err
		}
		agents[access] = agent
	}
	if err := ready.Wait(); err != nil {
		return nil, err
	}
	return agents, nil
}

// taskAgentConfig returns the task agent's config for an access level, and
// whether it may write. A read-only parent's subagent also loses bash.
func (c *coordinator) taskAgentConfig(access string, readOnly bool) (config.Agent, bool) {
	if access == accessWrite {
		return writeAgentConfig(c.cfg.Config()), true
	}
	task := c.cfg.Config().Agents[config.AgentTask]
	if readOnly {
		task.AllowedTools = slices.DeleteFunc(slices.Clone(task.AllowedTools), func(name string) bool {
			return name == tools.BashToolName
		})
	}
	return task, false
}

// buildTaskAgent schedules one variant of the task subagent into ready; the
// caller waits on the group, so several variants can build concurrently.
// modelsFn, when set, replaces the shared subagent model set; a dispatch
// with a model override uses it to run the variant on the overridden model.
func (c *coordinator) buildTaskAgent(ctx context.Context, ready *errgroup.Group, agentCfg config.Agent, canWrite bool, modelsFn func() ModelSet) (SessionAgent, error) {
	pr, err := c.newPrompt("task",
		prompt.WithWorkingDir(c.cfg.WorkingDir()),
		prompt.WithCanWrite(canWrite),
	)
	if err != nil {
		return nil, err
	}
	return c.buildAgentWithModels(ctx, ready, pr, agentCfg, true, modelsFn)
}

// ownAgentCall is what one of the user's own agents makes of a call.
type ownAgentCall struct {
	access string
	// brief is the prompt together with the agent's instructions.
	brief string
	// model and provider are empty for an agent without a model of its own.
	model, provider string
}

// ownAgent applies the named agent to a call, or changes nothing without a
// name. The agent's file decides what it may do, and not the call. Under a
// read-only parent it can only read.
func (c *coordinator) ownAgent(name, access, prompt string, readOnly bool) (ownAgentCall, string) {
	name = strings.TrimSpace(name)
	if name == "" {
		return ownAgentCall{access: access, brief: prompt}, ""
	}
	agent, err := subagents.Find(c.cfg.Config(), name)
	if err != nil {
		return ownAgentCall{}, err.Error()
	}
	call := ownAgentCall{access: agent.Access, brief: agent.Brief(prompt)}
	if readOnly {
		call.access = accessRead
	}
	call.provider, call.model = agent.ModelParts()
	return call, ""
}

func (c *coordinator) agentTool(ctx context.Context, parentAgentID string) (fantasy.AgentTool, error) {
	readOnly := readOnlyParent(parentAgentID)
	agents, err := c.taskAgents(ctx, readOnly)
	if err != nil {
		return nil, err
	}
	return fantasy.NewParallelAgentTool(
		AgentToolName,
		strings.TrimSpace(agentToolDescription)+subagents.Catalog(subagents.Load(c.cfg.Config())),
		func(ctx context.Context, params AgentParams, call fantasy.ToolCall) (fantasy.ToolResponse, error) {
			if params.Prompt == "" {
				return fantasy.NewTextErrorResponse("prompt is required"), nil
			}

			own, refusal := c.ownAgent(params.Agent, params.Access, params.Prompt, readOnly)
			if refusal != "" {
				return fantasy.NewTextErrorResponse(refusal), nil
			}
			agent, refusal := resolveSubAgent(agents, own.access, readOnly)
			if refusal != "" {
				return fantasy.NewTextErrorResponse(refusal), nil
			}

			sessionID := tools.GetSessionFromContext(ctx)
			if sessionID == "" {
				return fantasy.ToolResponse{}, errors.New("session id missing from context")
			}

			agentMessageID := tools.GetMessageFromContext(ctx)
			if agentMessageID == "" {
				return fantasy.ToolResponse{}, errors.New("agent message id missing from context")
			}

			if own.model != "" {
				override := AgentDispatchParams{Model: own.model, Provider: own.provider}
				agent, _, _, refusal = c.overrideDispatchAgent(ctx, own.access, readOnly, override, sessionID)
				if refusal != "" {
					return fantasy.NewTextErrorResponse(fmt.Sprintf("agent %q can't start: %s", params.Agent, refusal)), nil
				}
				own.provider = agent.Model().ModelCfg.Provider
			} else if _, ok := c.workerSelection(); ok {
				worker, _, _, refusal := c.overrideDispatchAgent(ctx, own.access, readOnly, AgentDispatchParams{}, sessionID)
				if worker != nil && refusal == "" {
					agent = worker
				}
			}

			return c.runSubAgentMaybeBackground(ctx, AgentToolName, subAgentParams{
				Agent:          agent,
				SessionID:      sessionID,
				AgentMessageID: agentMessageID,
				ToolCallID:     call.ID,
				Prompt:         params.Prompt,
				Brief:          own.brief,
				SessionTitle:   "New Agent Session",
				Access:         accessOrRead(own.access),
				Model:          own.model,
				Provider:       own.provider,
				ReadOnly:       readOnly,
				Tool:           AgentToolName,
			})
		},
	), nil
}
