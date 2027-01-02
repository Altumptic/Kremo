package dialog

import (
	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/i18n"
	"github.com/Altumptic/Iskro/internal/ui/common"
)

// LanguageID is the identifier for the agent language picker dialog.
const LanguageID = "language"

// agentLanguages lists the languages the agent speaks, in order.
var agentLanguages = []PickerOption{
	{ID: string(config.LanguageAuto), Title: "Auto", Description: "Answer in Ukrainian when you write in Ukrainian, otherwise in English"},
	{ID: string(config.LanguageEnglish), Title: "English", Description: "Always answer in English"},
	{ID: string(config.LanguageUkrainian), Title: "Українська", Description: "Завжди відповідати українською"},
}

// NewLanguage creates a new agent language picker dialog.
func NewLanguage(com *common.Common) *OptionPicker {
	current := config.LanguageAuto
	if cfg := com.Config(); cfg != nil {
		current = cfg.Options.GetLanguage()
	}
	return newOptionPicker(com, LanguageID, i18n.T("Vatra's Language"), agentLanguages, string(current), func(id string) Action {
		return ActionSelectLanguage{Language: config.Language(id)}
	})
}
