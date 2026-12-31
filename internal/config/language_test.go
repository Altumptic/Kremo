package config_test

import (
	"testing"

	"github.com/Altumptic/Kremo/internal/config"
	"github.com/stretchr/testify/require"
)

func TestOptionsLanguage(t *testing.T) {
	t.Parallel()

	var none *config.Options
	require.Equal(t, config.LanguageAuto, none.GetLanguage())
	require.Equal(t, config.LanguageAuto, (&config.Options{}).GetLanguage())
	require.Equal(t, config.LanguageUkrainian, (&config.Options{Language: "uk"}).GetLanguage())

	require.Equal(t, "in English", config.LanguageEnglish.Rule())
	require.Equal(t, "in Ukrainian", config.LanguageUkrainian.Rule())
	require.Contains(t, config.LanguageAuto.Rule(), "in English otherwise")
}

func TestConfigValidateLanguage(t *testing.T) {
	t.Parallel()

	for _, lang := range []config.Language{"", "auto", "en", "uk"} {
		cfg := &config.Config{Options: &config.Options{Language: lang}}
		require.NoError(t, cfg.ValidateLanguage(), "language %q should be valid", lang)
	}

	cfg := &config.Config{Options: &config.Options{Language: "fr"}}
	require.ErrorContains(t, cfg.ValidateLanguage(), "expected auto, en, or uk")
}

func TestShellConfigOptionLanguage(t *testing.T) {
	store := loadKremoSh(t, `option language uk`)
	require.Equal(t, config.LanguageUkrainian, store.Config().Options.Language)

	_, err := loadKremoShErr(t, `option language fr`)
	require.ErrorContains(t, err, "expects auto, en, or uk")
}
