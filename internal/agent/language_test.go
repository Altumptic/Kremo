package agent

import (
	"testing"

	"github.com/Altumptic/Kremo/internal/config"
	"github.com/stretchr/testify/require"
)

// TestPromptsFollowLanguage asserts every prompt whose text a user reads names
// the configured language, and that no placeholder reaches a model.
func TestPromptsFollowLanguage(t *testing.T) {
	store := promptStore(t, nil)
	for lang, want := range map[config.Language]string{
		"":                       "in English otherwise",
		config.LanguageEnglish:   " in English",
		config.LanguageUkrainian: " in Ukrainian",
	} {
		store.Config().Options.Language = lang
		for _, name := range []string{"coder", "plan", "task"} {
			p, err := loadPrompt(store, name)
			require.NoError(t, err)
			text, err := p.Build(t.Context(), "", "", store)
			require.NoError(t, err)
			require.Contains(t, text, want, "%s prompt, language %q", name, lang)
			require.Contains(t, text, "Kemchyk", "%s prompt", name)
		}

		a := &sessionAgent{cfg: store}
		for _, name := range []string{"title", "summary"} {
			text := a.plainPrompt(name)
			require.Contains(t, text, want, "%s prompt, language %q", name, lang)
			require.NotContains(t, text, languagePlaceholder, "%s prompt", name)
		}
	}
}
