package config

import (
	"testing"

	"charm.land/catwalk/v3/pkg/catwalk"
	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Iskro/internal/csync"
)

func TestParseStrataLevel(t *testing.T) {
	t.Parallel()
	for text, want := range map[string]StrataLevel{
		"": StrataOff, "off": StrataOff, "base": StrataBase, " Ridge ": StrataRidge, "3": StrataPeak,
		"STRATA-04 SUMMIT": StrataSummit, "strata-01": StrataBase, "04": StrataSummit,
	} {
		got, ok := ParseStrataLevel(text)
		require.True(t, ok, text)
		require.Equal(t, want, got, text)
	}
	for _, text := range []string{"ultra", "5", "base ridge"} {
		_, ok := ParseStrataLevel(text)
		require.False(t, ok, text)
	}
}

func thinker(levels ...string) catwalk.Model {
	m := catwalk.Model{ID: "m", DefaultMaxTokens: 64_000}
	m.Reasoning.Thinking = "toggleable"
	for _, level := range levels {
		m.Reasoning.EffortLevels = append(m.Reasoning.EffortLevels, catwalk.EffortLevel{Value: level})
	}
	return m
}

// Every model gets the nearest effort it has, whatever its provider calls it.
func TestStrataEffortFitsEveryModel(t *testing.T) {
	t.Parallel()
	for name, tc := range map[string]struct {
		levels []string
		want   [4]string
	}{
		"common":     {[]string{"low", "medium", "high"}, [4]string{"low", "medium", "high", "high"}},
		"wide":       {[]string{"none", "low", "medium", "high", "xhigh", "max"}, [4]string{"none", "medium", "high", "max"}},
		"unsorted":   {[]string{"high", "low", "minimal"}, [4]string{"minimal", "high", "high", "high"}},
		"two":        {[]string{"low", "high"}, [4]string{"low", "high", "high", "high"}},
		"one":        {[]string{"high"}, [4]string{"high", "high", "high", "high"}},
		"own names":  {[]string{"quick", "normal", "deep", "deepest"}, [4]string{"quick", "normal", "deep", "deepest"}},
		"no levels":  {nil, [4]string{"", "", "", ""}},
		"only light": {[]string{"none", "minimal"}, [4]string{"none", "minimal", "minimal", "minimal"}},
	} {
		for i, level := range StrataLevels {
			effort, think := level.Effort(thinker(tc.levels...))
			require.Equal(t, tc.want[i], effort, "%s at %s", name, level)
			require.Equal(t, i >= 2, think, "%s at %s", name, level)
		}
	}
	effort, think := StrataSummit.Effort(catwalk.Model{ID: "plain"})
	require.Empty(t, effort)
	require.False(t, think, "a model that can't think is not asked to")
}

func strataConfig() *Config {
	providers := csync.NewMap[string, ProviderConfig]()
	strong, light := thinker("low", "medium", "high"), catwalk.Model{ID: "light"}
	strong.ID = "strong"
	providers.Set("cloud", ProviderConfig{ID: "cloud", APIKey: "key", Models: []catwalk.Model{strong, light}})
	budget := thinker()
	budget.ID = "budget"
	providers.Set("anthropic", ProviderConfig{ID: "anthropic", APIKey: "key", Models: []catwalk.Model{budget}})
	return &Config{
		Providers: providers,
		Options:   &Options{},
		Models: map[SelectedModelType]SelectedModel{
			SelectedModelTypeLarge: {Provider: "cloud", Model: "strong"},
			SelectedModelTypeSmall: {Provider: "cloud", Model: "light"},
		},
	}
}

func TestStrataChoosesTheModel(t *testing.T) {
	t.Parallel()
	cfg := strataConfig()
	chat := cfg.Models[SelectedModelTypeLarge]
	models := func() (out []string) {
		for _, info := range cfg.Strata(chat).Levels {
			out = append(out, info.Model.Model+":"+info.Model.ReasoningEffort)
		}
		return out
	}
	require.Equal(t, []string{"light:", "strong:medium", "strong:high", "strong:high"}, models())

	cfg.Models[StrataSummit.ModelSlot()] = SelectedModel{Provider: "anthropic", Model: "budget"}
	info := cfg.StrataLevelInfo(StrataSummit, chat)
	require.True(t, info.Chosen)
	require.Equal(t, "budget", info.Model.Model)
	require.True(t, info.Model.Think)
	require.Equal(t, map[string]any{"thinking": map[string]any{"budget_tokens": int64(32_000)}}, info.Model.ProviderOptions)
	require.Nil(t, cfg.Models[StrataSummit.ModelSlot()].ProviderOptions, "the settings are left alone")

	// A model that is gone gives way to the chat's, and the level says so.
	cfg.Models[StrataRidge.ModelSlot()] = SelectedModel{Provider: "cloud", Model: "gone"}
	info = cfg.StrataLevelInfo(StrataRidge, chat)
	require.True(t, info.Unavailable)
	require.Equal(t, "strong", info.Model.Model)

	delete(cfg.Models, SelectedModelTypeSmall)
	require.Equal(t, "strong:low", models()[0], "without a light model BASE runs on the chat's")
}

func TestStrataLevelSetting(t *testing.T) {
	t.Parallel()
	cfg := strataConfig()
	require.Equal(t, StrataOff, cfg.StrataLevel())
	for value, want := range map[StrataLevel]StrataLevel{"peak": StrataPeak, "off": StrataOff, "nonsense": StrataOff} {
		cfg.Options.Strata = value
		require.Equal(t, want, cfg.StrataLevel())
	}
	require.True(t, SelectedModelType("peak").Valid())
	require.False(t, SelectedModelType("").Valid())
	require.False(t, SelectedModelType("off").Valid())
}
