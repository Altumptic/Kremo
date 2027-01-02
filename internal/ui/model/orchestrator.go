package model

import (
	"context"
	"fmt"
	"slices"
	"time"

	tea "charm.land/bubbletea/v2"
	"charm.land/catwalk/v3/pkg/catwalk"
	"github.com/charmbracelet/x/ansi"

	"github.com/Altumptic/Kremo/internal/activity"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/ui/dialog"
	"github.com/Altumptic/Kremo/internal/ui/util"
)

// activityLoadedMsg brings the report the activity dialog waits for.
type activityLoadedMsg struct {
	all    bool
	year   int
	report activity.Report
	err    error
}

// chatUsageMsg is what one chat used.
type chatUsageMsg struct {
	sessionID string
	usage     activity.Chat
}

// openOrchestratorDialog opens the orchestrator dialog.
func (m *UI) openOrchestratorDialog() {
	if m.dialog.ContainsDialog(dialog.OrchestratorID) {
		m.dialog.BringToFront(dialog.OrchestratorID)
		return
	}
	var brain *catwalk.Model
	if model := m.selectedLargeModel(); model != nil {
		brain = &model.CatwalkCfg
	}
	m.dialog.OpenDialog(dialog.NewOrchestrator(m.com, brain))
}

// openWorkerModels opens the list of models to choose the worker from.
func (m *UI) openWorkerModels() tea.Cmd {
	cmd := m.openModelsDialog()
	if d, ok := m.dialog.Dialog(dialog.ModelsID).(*dialog.Models); ok {
		if err := d.SetModelType(dialog.ModelTypeWorker); err != nil {
			return util.ReportError(err)
		}
	}
	return cmd
}

// setOrchestrator turns the orchestrator on or off, from the next message.
func (m *UI) setOrchestrator(on bool) tea.Cmd {
	if err := m.com.Workspace.SetConfigField(config.ScopeGlobal, "options.orchestrator", on); err != nil {
		return util.ReportError(err)
	}
	cfg := m.com.Config()
	if cfg == nil || cfg.Options == nil {
		return nil
	}
	cfg.Options.Orchestrator = on
	m.updateLayoutAndSize()
	if !on {
		return util.ReportInfo(i18n.T("Orchestrator is off"))
	}
	state := cfg.Orchestrator()
	if problem := dialog.OrchestratorProblem(state.Problem); problem != "" {
		return util.ReportWarn(problem)
	}
	return util.ReportInfo(fmt.Sprintf(i18n.T("Orchestrator is on, the worker is %s"), dialog.ModelTitle(cfg, state.Worker.Provider, state.Worker.Model)))
}

// orchestratorInfo names the worker under the chat's model, with what it has
// saved in this chat. It is empty while the orchestrator does nothing.
func (m *UI) orchestratorInfo(width int) string {
	cfg := m.com.Config()
	if cfg == nil {
		return ""
	}
	state := cfg.Orchestrator()
	if !state.Active() {
		return ""
	}
	t := m.com.Styles
	text := fmt.Sprintf(i18n.T("worker: %s"), dialog.ModelTitle(cfg, state.Worker.Provider, state.Worker.Model))
	info := t.ModelInfo.ProviderFallback.Render(ansi.Truncate(text, max(0, width-2), "…"))
	if m.session != nil && m.chatUsage.sessionID == m.session.ID && m.chatUsage.usage.Saved >= 0.01 {
		info += "\n" + t.ModelInfo.ProviderFallback.Render(ansi.Truncate(
			fmt.Sprintf(i18n.T("saved ≈%s"), activity.Money(m.chatUsage.usage.Saved)), max(0, width-2), "…"))
	}
	return info
}

// loadChatUsage reads what a chat used. Only the orchestrator shows it.
func (m *UI) loadChatUsage(sessionID string) tea.Cmd {
	cfg := m.com.Config()
	if cfg == nil || !cfg.Orchestrator().Active() {
		return nil
	}
	ws := m.com.Workspace
	return func() tea.Msg {
		usage, err := ws.ChatUsage(context.Background(), sessionID)
		if err != nil {
			// The figure is a nicety, and the next request reads it again.
			return nil
		}
		return chatUsageMsg{sessionID: sessionID, usage: usage}
	}
}

// setChatUsage shows what was loaded, making room for it when needed.
func (m *UI) setChatUsage(msg chatUsageMsg) {
	before := m.chatUsage.sessionID == msg.sessionID && m.chatUsage.usage.Saved >= 0.01
	m.chatUsage = msg
	if before != (msg.usage.Saved >= 0.01) {
		m.updateLayoutAndSize()
	}
}

// openActivityDialog opens the activity calendar and loads it.
func (m *UI) openActivityDialog() tea.Cmd {
	if m.dialog.ContainsDialog(dialog.ActivityID) {
		m.dialog.BringToFront(dialog.ActivityID)
		return nil
	}
	m.dialog.OpenDialog(dialog.NewActivity(m.com))
	return m.loadActivity(false, 0)
}

// hideModel leaves a model out of the lists, or brings it back.
func (m *UI) hideModel(msg dialog.ActionHideModel) tea.Cmd {
	cfg := m.com.Config()
	if cfg == nil || cfg.Options == nil {
		return nil
	}
	id := msg.Provider + "/" + msg.Model
	hidden := slices.DeleteFunc(slices.Clone(cfg.Options.HiddenModels), func(h string) bool { return h == id })
	if msg.Hide {
		hidden = append(hidden, id)
	}
	if err := m.com.Workspace.SetConfigField(config.ScopeGlobal, "options.hidden_models", hidden); err != nil {
		return util.ReportError(err)
	}
	if cfg := m.com.Config(); cfg != nil && cfg.Options != nil {
		cfg.Options.HiddenModels = hidden
	}
	if models, ok := m.dialog.Dialog(dialog.ModelsID).(*dialog.Models); ok {
		if err := models.ReloadProviders(); err != nil {
			return util.ReportError(err)
		}
	}
	return nil
}

// switchActivity starts or stops keeping the activity.
func (m *UI) switchActivity(on bool) tea.Cmd {
	if err := m.com.Workspace.SetConfigField(config.ScopeGlobal, "options.disable_activity", !on); err != nil {
		return util.ReportError(err)
	}
	if cfg := m.com.Config(); cfg != nil && cfg.Options != nil {
		cfg.Options.DisableActivity = !on
	}
	if on {
		return util.ReportInfo(i18n.T("Activity is on"))
	}
	return util.ReportInfo(i18n.T("Activity is off"))
}

func (m *UI) loadActivity(all bool, year int) tea.Cmd {
	ws := m.com.Workspace
	return func() tea.Msg {
		days, until := 0, time.Time{}
		if year != 0 {
			days, until = activity.Year(year, time.Now())
		}
		report, err := ws.Activity(context.Background(), all, days, until)
		return activityLoadedMsg{all: all, year: year, report: report, err: err}
	}
}
