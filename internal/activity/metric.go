package activity

import (
	"fmt"
	"math"
	"slices"
)

// Metric is what a calendar measures days by.
type Metric string

const (
	MetricTokens   Metric = "tokens"
	MetricCost     Metric = "cost"
	MetricRequests Metric = "requests"
)

// Metrics lists every metric, in the order they are offered.
var Metrics = []Metric{MetricTokens, MetricCost, MetricRequests}

// Value returns what the metric measures.
func (m Metric) Value(t Totals) float64 {
	switch m {
	case MetricCost:
		return t.Cost
	case MetricRequests:
		return float64(t.Requests)
	default:
		return float64(t.Tokens)
	}
}

// Levels is the number of shades above an empty day.
const Levels = 4

// Scale returns a function that gives a value its shade, from 0 for nothing
// to [Levels]. Days are compared to a busy one rather than to the busiest, so
// a single huge day does not make all the others look empty.
func Scale(values []float64) func(float64) int {
	var some []float64
	for _, v := range values {
		if v > 0 {
			some = append(some, v)
		}
	}
	if len(some) == 0 {
		return func(float64) int { return 0 }
	}
	slices.Sort(some)
	busy := some[int(math.Ceil(0.9*float64(len(some))))-1]
	return func(v float64) int {
		if v <= 0 {
			return 0
		}
		return min(Levels, int(math.Ceil(v/busy*Levels)))
	}
}

// Short writes a count briefly: 950, 1.2K, 34M.
func Short(n int64) string {
	value, unit := float64(n), ""
	for _, next := range []string{"K", "M", "B"} {
		if value < 999.5 {
			break
		}
		value, unit = value/1000, next
	}
	if unit == "" || value >= 99.95 {
		return fmt.Sprintf("%.0f%s", value, unit)
	}
	text := fmt.Sprintf("%.1f", value)
	if text[len(text)-2:] == ".0" {
		text = text[:len(text)-2]
	}
	return text + unit
}

// Money writes a cost in dollars.
func Money(cost float64) string {
	if cost > 0 && cost < 0.01 {
		return "<$0.01"
	}
	return fmt.Sprintf("$%.2f", cost)
}
