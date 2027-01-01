package app

import (
	"context"

	"github.com/Altumptic/Kremo/internal/activity"
)

// ActivityReport adds up what was used in this project, or in every project,
// over the last days. Zero days is a year.
func (app *App) ActivityReport(ctx context.Context, all bool, days int) (activity.Report, error) {
	return app.Activity.Report(ctx, activity.Options{
		Days:    days,
		All:     all,
		Path:    app.config.WorkingDir(),
		DataDir: app.config.Config().Options.DataDirectory,
	})
}
