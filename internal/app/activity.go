package app

import (
	"context"
	"time"

	"github.com/Altumptic/Iskro/internal/activity"
)

// ActivityReport adds up what was used in this project, or in every project,
// over some days that end with until. Zero days is a year, and a zero until
// is today.
func (app *App) ActivityReport(ctx context.Context, all bool, days int, until time.Time) (activity.Report, error) {
	return app.Activity.Report(ctx, activity.Options{
		Days:    days,
		Until:   until,
		All:     all,
		Path:    app.config.WorkingDir(),
		DataDir: app.config.Config().Options.DataDirectory,
	})
}
