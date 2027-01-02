package dialog

import (
	"cmp"

	"github.com/Altumptic/Iskro/internal/config"
)

// ModelTitle returns a model's display name, or its ID when the model is no
// longer known.
func ModelTitle(cfg *config.Config, provider, model string) string {
	if cfg != nil && cfg.Providers != nil {
		if known := cfg.GetModel(provider, model); known != nil {
			return cmp.Or(known.Name, model)
		}
	}
	return model
}
