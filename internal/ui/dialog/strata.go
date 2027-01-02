package dialog

import (
	"fmt"

	"github.com/Altumptic/Iskro/internal/activity"
	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/i18n"
	"github.com/Altumptic/Iskro/internal/ui/common"
)

// StrataID is the identifier for the dialog of the Strata levels.
const StrataID = "strata"

// strataFor says what each level is for.
var strataFor = map[config.StrataLevel]string{
	config.StrataBase:   "Quick questions, translation, small edits to text, logs. It only reads files.",
	config.StrataRidge:  "Daily coding, changes to a file or a few, tests. Other tools come out when needed.",
	config.StrataPeak:   "Hard architecture, audits, bugs nobody can place. It searches the project and checks the whole change.",
	config.StrataSummit: "Systems from scratch, deep security audits, big migrations. Every tool, and subagents check the result.",
}

// NewStrata creates the dialog that chooses how much model, context and
// tooling every message gets. chat is the chat's own model.
func NewStrata(com *common.Common, chat config.SelectedModel) *OptionPicker {
	cfg := com.Config()
	state := cfg.Strata(chat)
	options := []PickerOption{{
		ID:          config.StrataOffName,
		Title:       "No Level",
		Description: "The chat's model with its own settings and every tool.",
	}}
	for _, info := range state.Levels {
		options = append(options, PickerOption{
			ID:          string(info.Level),
			Title:       info.Level.Title(),
			Description: i18n.T(strataFor[info.Level]) + "\n" + strataRunsOn(cfg, info),
		})
	}
	if state.Level != config.StrataOff {
		options = append(options, PickerOption{
			ID:          "model",
			Title:       fmt.Sprintf(i18n.T("Choose the Model of %s"), state.Level.Title()),
			Description: "The level then runs on it whatever model the chat has.",
		})
		if _, chosen := cfg.Models[state.Level.ModelSlot()]; chosen {
			options = append(options, PickerOption{
				ID:          "reset",
				Title:       fmt.Sprintf(i18n.T("Reset the Model of %s"), state.Level.Title()),
				Description: "The level then goes by your other models: BASE by the small one, the rest by the chat's.",
			})
		}
	}
	return newOptionPicker(com, StrataID, i18n.T("Strata Level"), options, state.Level.String(), func(id string) Action {
		switch id {
		case "model":
			return ActionChooseStrataModel{Level: state.Level}
		case "reset":
			return ActionResetStrataModel{Level: state.Level}
		}
		level, _ := config.ParseStrataLevel(id)
		return ActionSetStrata{Level: level}
	})
}

// strataRunsOn says which model a level has now and how large its requests
// may be.
func strataRunsOn(cfg *config.Config, info config.StrataLevelInfo) string {
	text := ModelTitle(cfg, info.Model.Provider, info.Model.Model)
	if text == "" {
		text = i18n.T("no model")
	}
	if effort := info.Model.ReasoningEffort; effort != "" {
		text = fmt.Sprintf(i18n.T("%s, reasoning %s"), text, common.FormatReasoningEffort(effort))
	}
	limit := i18n.T("no limit of tokens")
	if tokens := info.Limits.ContextTokens; tokens > 0 {
		limit = fmt.Sprintf(i18n.T("up to %s tokens a request"), activity.Short(tokens))
	}
	text = fmt.Sprintf("%s, %s.", text, limit)
	if info.Unavailable {
		text += " " + i18n.T("The model chosen for this level is not available now.")
	}
	return text
}
