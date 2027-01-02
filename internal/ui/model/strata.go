package model

import (
	"fmt"

	tea "charm.land/bubbletea/v2"
	"github.com/charmbracelet/x/ansi"

	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/i18n"
	"github.com/Altumptic/Iskro/internal/ui/dialog"
	"github.com/Altumptic/Iskro/internal/ui/util"
	"github.com/Altumptic/Iskro/internal/workspace"
)

// chatModel returns the model of the open chat as it is selected.
func (m *UI) chatModel() config.SelectedModel {
	if model := m.selectedLargeModel(); model != nil && model.ModelCfg.Model != "" {
		return model.ModelCfg
	}
	if cfg := m.com.Config(); cfg != nil {
		return cfg.Models[config.SelectedModelTypeLarge]
	}
	return config.SelectedModel{}
}

// openStrataDialog opens the choice of the Strata level.
func (m *UI) openStrataDialog() {
	if m.dialog.ContainsDialog(dialog.StrataID) {
		m.dialog.BringToFront(dialog.StrataID)
		return
	}
	if m.com.Config() == nil {
		return
	}
	m.dialog.OpenDialog(dialog.NewStrata(m.com, m.chatModel()))
}

// openStrataModels opens the list of models to choose a level's from.
func (m *UI) openStrataModels(level config.StrataLevel) tea.Cmd {
	modelType, ok := dialog.StrataModelType(level)
	if !ok {
		return nil
	}
	cmd := m.openModelsDialog()
	if d, ok := m.dialog.Dialog(dialog.ModelsID).(*dialog.Models); ok {
		if err := d.SetModelType(modelType); err != nil {
			return util.ReportError(err)
		}
	}
	return cmd
}

// resetStrataModel takes the level's own model away.
func (m *UI) resetStrataModel(level config.StrataLevel) tea.Cmd {
	if err := m.com.Workspace.RemoveConfigField(config.ScopeGlobal, "models."+string(level.ModelSlot())); err != nil {
		return util.ReportError(err)
	}
	return m.setStrata(level)
}

// setStrata changes the level, from the next message on.
func (m *UI) setStrata(level config.StrataLevel) tea.Cmd {
	if err := m.com.Workspace.SetConfigField(config.ScopeGlobal, "options.strata", level.String()); err != nil {
		return util.ReportError(err)
	}
	cfg := m.com.Config()
	if cfg == nil || cfg.Options == nil {
		return nil
	}
	cfg.Options.Strata = level
	m.updateLayoutAndSize()
	if level == config.StrataOff {
		return util.ReportInfo(i18n.T("Messages run without a Strata level"))
	}
	info := cfg.StrataLevelInfo(level, m.chatModel())
	return util.ReportInfo(fmt.Sprintf(i18n.T("%s is on, the model is %s"), level.Title(), dialog.ModelTitle(cfg, info.Model.Provider, info.Model.Model)))
}

// strataModel returns what the next message runs on: the chat's model, or
// the one the level puts in its place.
func (m *UI) strataModel(model *workspace.AgentModel) *workspace.AgentModel {
	cfg := m.com.Config()
	if model == nil || cfg == nil || cfg.Providers == nil || cfg.StrataLevel() == config.StrataOff {
		return model
	}
	sel := cfg.StrataLevelInfo(cfg.StrataLevel(), model.ModelCfg).Model
	known := cfg.GetModel(sel.Provider, sel.Model)
	if known == nil {
		return model
	}
	return &workspace.AgentModel{CatwalkCfg: *known, ModelCfg: sel}
}

// strataInfo names the level under the model, or returns nothing without one.
func (m *UI) strataInfo(width int) string {
	cfg := m.com.Config()
	if cfg == nil || cfg.StrataLevel() == config.StrataOff {
		return ""
	}
	return m.com.Styles.ModelInfo.ProviderFallback.Render(ansi.Truncate(cfg.StrataLevel().Title(), max(0, width-2), "…"))
}
