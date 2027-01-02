package agent

import (
	"context"
	_ "embed"
	"errors"
	"fmt"
	"slices"
	"strings"
	"text/template"

	"github.com/Altumptic/Iskro/internal/agent/prompt"
	"github.com/Altumptic/Iskro/internal/agent/tools"
	"github.com/Altumptic/Iskro/internal/config"
)

//go:embed templates/orchestrator.md
var orchestratorText string

//go:embed templates/orchestrator_worker.md
var orchestratorWorkerText string

var orchestratorTmpl = template.Must(template.New("orchestrator").Parse(orchestratorText))

// workerSelection returns the model subagents run on while the orchestrator
// is working, or false when they follow the chat's model.
func (c *coordinator) workerSelection() (config.SelectedModel, bool) {
	o := c.cfg.Config().Orchestrator()
	return o.Worker, o.Active()
}

// orchestratorPrompt returns what the orchestrator adds to an agent's system
// prompt: to a main agent how to hand work over, to a subagent how to report.
// It is empty while the orchestrator does nothing, and for an agent without
// the means to delegate.
func (c *coordinator) orchestratorPrompt(agentCfg config.Agent, isSubAgent bool) string {
	worker, active := c.workerSelection()
	if !active {
		return ""
	}
	if isSubAgent {
		return "\n\n" + strings.TrimSpace(orchestratorWorkerText)
	}
	names := c.effectiveToolNames(agentCfg, false)
	data := struct {
		Worker, Tool   string
		Send, CanWrite bool
	}{
		Worker:   worker.Provider + "/" + worker.Model,
		Send:     slices.Contains(names, AgentSendToolName),
		CanWrite: !readOnlyParent(agentCfg.ID) && slices.Contains(names, tools.EditToolName),
	}
	for _, name := range []string{AgentDispatchToolName, AgentToolName} {
		if slices.Contains(names, name) {
			data.Tool = name
			break
		}
	}
	if data.Tool == "" {
		return ""
	}
	var sb strings.Builder
	if err := orchestratorTmpl.Execute(&sb, data); err != nil {
		// The template is part of the program and is covered by tests.
		return ""
	}
	return "\n\n" + sb.String()
}

// systemPrompt renders an agent's whole system prompt for a model.
func (c *coordinator) systemPrompt(ctx context.Context, p *prompt.Prompt, agentCfg config.Agent, isSubAgent bool, model Model) (string, error) {
	text, err := p.Build(ctx, model.Model.Provider(), model.Model.Model(), c.cfg, c.omittedTools(model)...)
	if err != nil {
		return "", err
	}
	return text + c.orchestratorPrompt(agentCfg, isSubAgent), nil
}

// workerFailure tells the chat's model what to do when the worker model
// itself failed, since starting another worker would fail the same way. It is
// empty for a subagent on any other model.
func (c *coordinator) workerFailure(agent SessionAgent, err error) string {
	if errors.Is(err, context.Canceled) {
		return ""
	}
	worker, active := c.workerSelection()
	sel := agent.Model().ModelCfg
	if !active || sel.Provider != worker.Provider || sel.Model != worker.Model {
		return ""
	}
	return fmt.Sprintf(". The worker model %s/%s is not answering. Do this piece yourself, or start a subagent on another model by passing provider and model, and tell the user in one sentence that the worker model failed.", sel.Provider, sel.Model)
}
