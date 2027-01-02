// Package runreport writes what happens in a non-interactive run as JSON, for
// scripts and CI.
package runreport

import (
	"encoding/json"
	"fmt"
	"io"
	"strings"
	"time"

	"github.com/Altumptic/Iskro/internal/message"
)

// Formats of the output of iskro run.
const (
	FormatText   = "text"
	FormatJSON   = "json"
	FormatStream = "stream-json"
)

// Event is a line of the stream-json format, in the order things happened.
// The last one has the type "result", and is all the json format prints.
type Event struct {
	// Type is start, text, tool_call, tool_result or result.
	Type      string `json:"type"`
	SessionID string `json:"session_id,omitempty"`
	// Text is what the agent wrote, for text.
	Text string `json:"text,omitempty"`
	// ID links a tool_call with its tool_result.
	ID     string          `json:"id,omitempty"`
	Name   string          `json:"name,omitempty"`
	Input  json.RawMessage `json:"input,omitempty"`
	Output string          `json:"output,omitempty"`
	// IsError is set for a tool that failed.
	IsError bool `json:"is_error,omitempty"`
}

// Result is the end of a run.
type Result struct {
	Type      string `json:"type"`
	SessionID string `json:"session_id"`
	// Result is the final answer.
	Result  string `json:"result"`
	IsError bool   `json:"is_error"`
	Error   string `json:"error,omitempty"`
	// Provider and Model answered last.
	Provider   string `json:"provider,omitempty"`
	Model      string `json:"model,omitempty"`
	ToolCalls  int    `json:"tool_calls"`
	DurationMS int64  `json:"duration_ms"`
	// CostUSD is the cost of this run, not of the whole session.
	CostUSD float64 `json:"cost_usd"`
	// ContextTokens is how much of the model's context the session takes.
	ContextTokens int64 `json:"context_tokens"`
}

// Session is what a report needs to know of a session.
type Session struct {
	ID            string
	Cost          float64
	ContextTokens int64
}

// Reporter writes one run. It is not safe for concurrent use.
type Reporter struct {
	out    io.Writer
	stream bool

	start   time.Time
	session Session
	// old holds the messages from before the run, by ID, and seen what was
	// written of the others.
	old  map[string]bool
	seen map[string]bool
}

// New returns a reporter for a format, or nil for text, which needs none.
func New(out io.Writer, format string) (*Reporter, error) {
	switch format {
	case "", FormatText:
		return nil, nil
	case FormatJSON, FormatStream:
		return &Reporter{out: out, stream: format == FormatStream, seen: map[string]bool{}, old: map[string]bool{}}, nil
	default:
		return nil, fmt.Errorf("unknown output format %q; use text, json or stream-json", format)
	}
}

// Start begins a run in a session that holds earlier messages.
func (r *Reporter) Start(session Session, earlier []message.Message) error {
	r.start, r.session = time.Now(), session
	for _, msg := range earlier {
		r.old[msg.ID] = true
	}
	if !r.stream {
		return nil
	}
	return r.write(Event{Type: "start", SessionID: session.ID})
}

// Observe writes what is new in a message. Text is written once it is
// complete, since a repeated request can replace a part of it.
func (r *Reporter) Observe(msg message.Message) error {
	if !r.stream || msg.SessionID != r.session.ID || r.old[msg.ID] || msg.IsSummaryMessage {
		return nil
	}
	if msg.Role == message.Assistant && (msg.IsFinished() || len(msg.ToolCalls()) > 0) {
		text := strings.TrimSpace(msg.Content().Text)
		if text != "" && r.first("text", msg.ID) {
			if err := r.write(Event{Type: "text", Text: text}); err != nil {
				return err
			}
		}
	}
	for _, call := range msg.ToolCalls() {
		if !call.Finished || !r.first("call", call.ID) {
			continue
		}
		if err := r.write(Event{Type: "tool_call", ID: call.ID, Name: call.Name, Input: rawInput(call.Input)}); err != nil {
			return err
		}
	}
	for _, result := range msg.ToolResults() {
		if !r.first("result", result.ToolCallID) {
			continue
		}
		err := r.write(Event{Type: "tool_result", ID: result.ToolCallID, Name: result.Name, Output: result.Content, IsError: result.IsError})
		if err != nil {
			return err
		}
	}
	return nil
}

// Finish writes what the events did not bring, and then the result. runErr is
// how the run failed.
func (r *Reporter) Finish(session Session, msgs []message.Message, runErr error) error {
	result := Result{
		Type:          "result",
		SessionID:     r.session.ID,
		DurationMS:    time.Since(r.start).Milliseconds(),
		CostUSD:       max(0, session.Cost-r.session.Cost),
		ContextTokens: session.ContextTokens,
	}
	if runErr != nil {
		result.IsError, result.Error = true, runErr.Error()
	}
	for _, msg := range msgs {
		if err := r.Observe(msg); err != nil {
			return err
		}
		if r.old[msg.ID] || msg.IsSummaryMessage || msg.Role != message.Assistant {
			continue
		}
		result.ToolCalls += len(msg.ToolCalls())
		result.Provider, result.Model = msg.Provider, msg.Model
		if text := strings.TrimSpace(msg.Content().Text); text != "" {
			result.Result = text
		}
	}
	return r.write(result)
}

// first reports whether a part was not written yet, and marks it.
func (r *Reporter) first(kind, id string) bool {
	key := kind + ":" + id
	if r.seen[key] {
		return false
	}
	r.seen[key] = true
	return true
}

func (r *Reporter) write(line any) error {
	encoder := json.NewEncoder(r.out)
	encoder.SetEscapeHTML(false)
	return encoder.Encode(line)
}

// rawInput keeps the input of a tool as JSON, or as a string when a model
// wrote something else.
func rawInput(input string) json.RawMessage {
	if json.Valid([]byte(input)) {
		return json.RawMessage(input)
	}
	quoted, _ := json.Marshal(input)
	return quoted
}
