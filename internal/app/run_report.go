package app

import (
	"context"
	"errors"
	"fmt"

	"github.com/Altumptic/Iskro/internal/agent"
	"github.com/Altumptic/Iskro/internal/message"
	"github.com/Altumptic/Iskro/internal/pubsub"
	"github.com/Altumptic/Iskro/internal/runreport"
	"github.com/Altumptic/Iskro/internal/session"
)

func reportSession(s session.Session) runreport.Session {
	return runreport.Session{ID: s.ID, Cost: s.Cost, ContextTokens: s.PromptTokens + s.CompletionTokens}
}

// reportRun writes a run as JSON until the agent sends its result on done. A
// run that failed has its error both in the report and returned.
func (app *App) reportRun(
	ctx context.Context,
	report *runreport.Reporter,
	sessionID string,
	events <-chan pubsub.Event[message.Message],
	done <-chan error,
) error {
	for {
		select {
		case runErr := <-done:
			if ctx.Err() != nil {
				return ctx.Err()
			}
			if runErr != nil {
				if errors.Is(runErr, agent.ErrRequestCancelled) || errors.Is(runErr, context.Canceled) {
					runErr = errors.New("the run was cancelled")
				}
				runErr = fmt.Errorf("agent processing failed: %w", runErr)
			}
			msgs, err := app.Messages.List(ctx, sessionID)
			if err != nil {
				return errors.Join(runErr, fmt.Errorf("failed to list session messages: %w", err))
			}
			sess, err := app.Sessions.Get(ctx, sessionID)
			if err != nil {
				return errors.Join(runErr, err)
			}
			return errors.Join(runErr, report.Finish(reportSession(sess), msgs, runErr))

		case event, ok := <-events:
			if !ok {
				events = nil
				continue
			}
			if err := report.Observe(event.Payload); err != nil {
				return err
			}

		case <-ctx.Done():
			return ctx.Err()
		}
	}
}
