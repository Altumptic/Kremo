package config

import (
	"testing"

	"charm.land/catwalk/v3/pkg/catwalk"
	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Iskro/internal/csync"
)

func TestOrchestrator(t *testing.T) {
	t.Parallel()
	brain := SelectedModel{Provider: "dear", Model: "brain"}
	small := SelectedModel{Provider: "dear", Model: "small"}
	cheap := SelectedModel{Provider: "cheap", Model: "hands"}
	build := func(on bool, models map[SelectedModelType]SelectedModel) *Config {
		return &Config{
			Options: &Options{Orchestrator: on},
			Models:  models,
			Providers: csync.NewMapFrom(map[string]ProviderConfig{
				"dear":  {ID: "dear", APIKey: "k", Models: []catwalk.Model{{ID: "brain"}, {ID: "small"}}},
				"cheap": {ID: "cheap", APIKey: "k", Models: []catwalk.Model{{ID: "hands", Reasoning: catwalk.Reasoning{Thinking: catwalk.ThinkingToggleable, DefaultEffortLevel: "low"}}}},
				"off":   {ID: "off", APIKey: "k", Disable: true, Models: []catwalk.Model{{ID: "gone"}}},
			}),
		}
	}
	tests := []struct {
		name    string
		on      bool
		models  map[SelectedModelType]SelectedModel
		active  bool
		chosen  bool
		worker  string
		problem OrchestratorProblem
	}{
		{"off", false, map[SelectedModelType]SelectedModel{"large": brain, "worker": cheap}, false, true, "hands", ""},
		{"chosen worker", true, map[SelectedModelType]SelectedModel{"large": brain, "small": small, "worker": cheap}, true, true, "hands", ""},
		{"small model by default", true, map[SelectedModelType]SelectedModel{"large": brain, "small": small}, true, false, "small", ""},
		{"same model", true, map[SelectedModelType]SelectedModel{"large": brain, "small": brain}, false, false, "brain", OrchestratorSameModel},
		{"provider turned off", true, map[SelectedModelType]SelectedModel{"large": brain, "small": small, "worker": {Provider: "off", Model: "gone"}}, false, true, "gone", OrchestratorUnavailable},
		{"nothing configured", true, nil, false, false, "", OrchestratorUnavailable},
	}
	for _, tt := range tests {
		t.Run(tt.name, func(t *testing.T) {
			t.Parallel()
			o := build(tt.on, tt.models).Orchestrator()
			require.Equal(t, tt.active, o.Active())
			require.Equal(t, tt.chosen, o.Chosen)
			require.Equal(t, tt.worker, o.Worker.Model)
			require.Equal(t, tt.problem, o.Problem)
			if tt.worker == "hands" {
				require.Equal(t, "low", o.Worker.ReasoningEffort)
			}
		})
	}
}

func TestPriceRatio(t *testing.T) {
	t.Parallel()
	ratio, free := PriceRatio(catwalk.Pricing{Input: 5, Output: 25}, catwalk.Pricing{Input: 0.25, Output: 1.25})
	require.InDelta(t, 20, ratio, 1e-9)
	require.False(t, free)
	_, free = PriceRatio(catwalk.Pricing{Input: 5}, catwalk.Pricing{})
	require.True(t, free)
	ratio, free = PriceRatio(catwalk.Pricing{}, catwalk.Pricing{Input: 1})
	require.Zero(t, ratio)
	require.False(t, free)
}
