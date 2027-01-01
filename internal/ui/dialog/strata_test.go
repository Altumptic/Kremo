package dialog

import (
	"testing"

	"charm.land/catwalk/v3/pkg/catwalk"
	uv "github.com/charmbracelet/ultraviolet"
	"github.com/charmbracelet/x/ansi"
	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/csync"
)

func TestStrataRunsOn(t *testing.T) {
	t.Parallel()
	providers := csync.NewMap[string, config.ProviderConfig]()
	providers.Set("p", config.ProviderConfig{ID: "p", Models: []catwalk.Model{{ID: "m", Name: "Strong"}}})
	cfg := &config.Config{Providers: providers}
	info := config.StrataLevelInfo{Level: config.StrataRidge, Limits: config.StrataRidge.Limits(), Model: config.SelectedModel{Provider: "p", Model: "m", ReasoningEffort: "medium"}}
	require.Equal(t, "Strong, reasoning Medium, up to 12K tokens a request.", strataRunsOn(cfg, info))
	info = config.StrataLevelInfo{Level: config.StrataSummit, Model: config.SelectedModel{Provider: "p", Model: "m"}, Unavailable: true}
	require.Equal(t, "Strong, no limit of tokens. The model chosen for this level is not available now.", strataRunsOn(cfg, info))
	require.Equal(t, "no model, no limit of tokens.", strataRunsOn(cfg, config.StrataLevelInfo{}))
}

func TestStrataDialog(t *testing.T) {
	t.Parallel()
	d := NewStrata(newPickerTestCommon(), config.SelectedModel{})
	scr := uv.NewScreenBuffer(100, 40)
	d.Draw(scr, scr.Bounds())
	text := ansi.Strip(scr.Render())
	for _, want := range []string{"Strata Level", "No Level", "STRATA-01 BASE", "STRATA-02 RIDGE", "STRATA-03 PEAK", "STRATA-04 SUMMIT"} {
		require.Contains(t, text, want)
	}
	require.NotContains(t, text, "Choose the Model of", "there is no level to choose one for")
}

func TestStrataModelTypes(t *testing.T) {
	t.Parallel()
	for _, level := range config.StrataLevels {
		mt, ok := StrataModelType(level)
		require.True(t, ok)
		require.Equal(t, level.ModelSlot(), mt.Config())
		require.Equal(t, level.Title(), mt.String())
	}
	_, ok := StrataModelType(config.StrataOff)
	require.False(t, ok)
	require.Equal(t, config.StrataOff, ModelTypeWorker.strataLevel())
}
