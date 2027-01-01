package dialog

import (
	"cmp"
	"fmt"
	"math"

	"charm.land/catwalk/v3/pkg/catwalk"

	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/i18n"
	"github.com/Altumptic/Kremo/internal/ui/common"
)

// OrchestratorID is the identifier for the orchestrator dialog.
const OrchestratorID = "orchestrator"

// NewOrchestrator creates the dialog that turns the orchestrator on and off
// and leads to the choice of its worker model. brain is the chat's model.
func NewOrchestrator(com *common.Common, brain *catwalk.Model) *OptionPicker {
	var state config.Orchestrator
	worker := i18n.T("no model")
	if cfg := com.Config(); cfg != nil {
		state = cfg.Orchestrator()
		if model := cfg.GetModel(state.Worker.Provider, state.Worker.Model); model != nil {
			worker = cmp.Or(model.Name, model.ID)
			if brain != nil {
				worker += priceNote(brain.Pricing, model.Pricing)
			}
		}
	}
	brainName := i18n.T("The chat's model")
	if brain != nil {
		brainName = cmp.Or(brain.Name, brain.ID)
	}

	on := fmt.Sprintf(i18n.T("%s plans and checks, %s does the work."), brainName, worker)
	if note := OrchestratorProblem(state.Problem); note != "" {
		on = note
	}
	current := "off"
	if state.Enabled {
		current = "on"
	}
	options := []PickerOption{
		{ID: "on", Title: "On", Description: on},
		{ID: "off", Title: "Off", Description: "Kemchyk's helpers run on the chat's model."},
		{ID: "worker", Title: "Choose the Worker Model", Description: fmt.Sprintf(i18n.T("Now: %s"), worker)},
	}
	return newOptionPicker(com, OrchestratorID, i18n.T("Orchestrator"), options, current, func(id string) Action {
		if id == "worker" {
			return ActionChooseWorker{}
		}
		return ActionSetOrchestrator{On: id == "on"}
	})
}

// priceNote compares the worker's price with the brain's, or returns nothing
// when there is no saving to speak of.
func priceNote(brain, worker catwalk.Pricing) string {
	ratio, free := config.PriceRatio(brain, worker)
	switch {
	case free:
		return i18n.T(" (free)")
	case ratio >= 1.5:
		if ratio < 10 {
			ratio = math.Round(ratio*2) / 2
		} else {
			ratio = math.Round(ratio)
		}
		return fmt.Sprintf(i18n.T(" (%s %s cheaper)"), fmt.Sprint(ratio), times(ratio))
	}
	return ""
}

// times is the word after a number of times.
func times(n float64) string {
	if !i18n.Ukrainian() {
		return "times"
	}
	whole := int(n)
	switch {
	case float64(whole) != n:
		return "раза"
	case whole%10 == 1 && whole%100 != 11:
		return "раз"
	case whole%10 >= 2 && whole%10 <= 4 && (whole%100 < 12 || whole%100 > 14):
		return "рази"
	}
	return "разів"
}

// OrchestratorProblem explains why the orchestrator does nothing, or returns
// nothing when all is well.
func OrchestratorProblem(problem config.OrchestratorProblem) string {
	switch problem {
	case config.OrchestratorSameModel:
		return i18n.T("The worker is the same model as the chat's. Choose a cheaper one.")
	case config.OrchestratorUnavailable:
		return i18n.T("The worker model is not available now. Choose another one.")
	}
	return ""
}
