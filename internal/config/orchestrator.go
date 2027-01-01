package config

import (
	"cmp"

	"charm.land/catwalk/v3/pkg/catwalk"
)

// OrchestratorProblem says why an orchestrator that is on does nothing.
type OrchestratorProblem string

const (
	// OrchestratorSameModel means the worker is the chat's own default model,
	// so handing work over would save nothing.
	OrchestratorSameModel OrchestratorProblem = "same_model"
	// OrchestratorUnavailable means the chosen worker's provider is gone,
	// turned off or signed out, or no longer offers the model.
	OrchestratorUnavailable OrchestratorProblem = "unavailable"
)

// Orchestrator is how the work is split between the chat's model and the
// worker model.
type Orchestrator struct {
	Enabled bool `json:"enabled"`
	// Worker is the model that subagents run on.
	Worker SelectedModel `json:"worker"`
	// Chosen is false while the worker is the small model for want of a
	// choice.
	Chosen  bool                `json:"chosen"`
	Problem OrchestratorProblem `json:"problem,omitempty"`
}

// Active reports whether subagents run on the worker model.
func (o Orchestrator) Active() bool { return o.Enabled && o.Problem == "" }

// PriceRatio tells how many times cheaper the worker is than the brain, at
// three input tokens to one of output, the usual mix. It is zero when a price
// is unknown, and free is true for a worker that costs nothing next to a brain
// that does.
func PriceRatio(brain, worker catwalk.Pricing) (ratio float64, free bool) {
	blend := func(p catwalk.Pricing) float64 { return (3*p.Input + p.Output) / 4 }
	dear, cheap := blend(brain), blend(worker)
	if dear <= 0 {
		return 0, false
	}
	if cheap <= 0 {
		return 0, true
	}
	return dear / cheap, false
}

// Orchestrator returns the current split. It is worked out on every call, so
// a worker that comes back is used again.
func (c *Config) Orchestrator() Orchestrator {
	o := Orchestrator{Enabled: c.Options != nil && c.Options.Orchestrator}
	worker, ok := c.Models[SelectedModelTypeWorker]
	o.Chosen = ok && worker.Model != ""
	if !o.Chosen {
		worker = c.Models[SelectedModelTypeSmall]
	}
	o.Worker = worker
	if c.Providers == nil {
		o.Problem = OrchestratorUnavailable
		return o
	}
	model := c.GetModel(worker.Provider, worker.Model)
	provider, _ := c.Providers.Get(worker.Provider)
	large := c.Models[SelectedModelTypeLarge]
	switch {
	case model == nil, !c.IsModelAvailable(worker.Provider, worker.Model), provider.NeedsSignIn():
		o.Problem = OrchestratorUnavailable
	case worker.Provider == large.Provider && worker.Model == large.Model:
		o.Problem = OrchestratorSameModel
	case model.CanReason():
		o.Worker.ReasoningEffort = cmp.Or(worker.ReasoningEffort, model.Reasoning.DefaultEffortLevel)
	}
	return o
}
