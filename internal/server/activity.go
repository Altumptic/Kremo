package server

import (
	"net/http"
	"strconv"
	"time"

	"github.com/Altumptic/Iskro/internal/activity"
)

// handleGetWorkspaceActivity adds up what was used, by day.
func (c *controllerV1) handleGetWorkspaceActivity(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	days := 0
	if value := query.Get("days"); value != "" {
		var err error
		if days, err = strconv.Atoi(value); err != nil || days < 1 || days > activity.MaxDays {
			jsonError(w, http.StatusBadRequest, "days must be a number from 1 to "+strconv.Itoa(activity.MaxDays))
			return
		}
	}
	all := false
	if value := query.Get("all"); value != "" {
		var err error
		if all, err = strconv.ParseBool(value); err != nil {
			jsonError(w, http.StatusBadRequest, "all must be true or false")
			return
		}
	}
	var until time.Time
	if value := query.Get("until"); value != "" {
		var err error
		if until, err = time.Parse(time.DateOnly, value); err != nil {
			jsonError(w, http.StatusBadRequest, "until must be a date like 2027-01-31")
			return
		}
	}
	report, err := c.backend.UsageByDay(r.Context(), r.PathValue("id"), all, days, until)
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, report)
}

// handleGetWorkspaceSessionUsage adds up what one chat used.
func (c *controllerV1) handleGetWorkspaceSessionUsage(w http.ResponseWriter, r *http.Request) {
	usage, err := c.backend.ChatUsage(r.Context(), r.PathValue("id"), r.PathValue("sid"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, usage)
}

// handleGetWorkspaceOrchestrator tells how work is split between models.
func (c *controllerV1) handleGetWorkspaceOrchestrator(w http.ResponseWriter, r *http.Request) {
	state, err := c.backend.Orchestrator(r.PathValue("id"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, state)
}

// handleGetWorkspaceStrata tells what every Strata level runs on.
func (c *controllerV1) handleGetWorkspaceStrata(w http.ResponseWriter, r *http.Request) {
	state, err := c.backend.Strata(r.Context(), r.PathValue("id"), r.URL.Query().Get("session_id"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, state)
}
