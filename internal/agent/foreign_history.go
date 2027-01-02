package agent

import (
	"crypto/sha256"
	"encoding/hex"
	"regexp"
	"strings"

	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/message"
)

// A chat may move between providers, and each has rules for what comes back
// to it: a signature it did not make or a tool call ID of another shape fails
// the request. What a reply said and did is kept, so the next model goes on
// from there.

var (
	// plainCallID is a tool call ID that every provider takes, Mistral aside.
	plainCallID = regexp.MustCompile(`^[a-zA-Z0-9_-]{1,40}$`)
	// mistralCallID is the only shape Mistral takes.
	mistralCallID = regexp.MustCompile(`^[a-zA-Z0-9]{9}$`)
)

// modelNamed reports whether the provider or the model of sel has one of the
// names in it.
func modelNamed(sel config.SelectedModel, names ...string) bool {
	id := strings.ToLower(sel.Provider + "/" + sel.Model)
	for _, name := range names {
		if strings.Contains(id, name) {
			return true
		}
	}
	return false
}

// foreignHistory returns msgs with the replies of other providers rewritten so
// that sel takes them. Messages are copied, not mutated.
func foreignHistory(msgs []message.Message, sel config.SelectedModel) []message.Message {
	foreign := func(m message.Message) bool {
		return m.Role == message.Assistant && m.Provider != "" && m.Provider != sel.Provider
	}
	found := false
	for _, m := range msgs {
		found = found || foreign(m)
	}
	if !found {
		return msgs
	}

	taken, size := plainCallID, 24
	if modelNamed(sel, "mistral", "ministral", "codestral", "devstral", "magistral", "pixtral") {
		taken, size = mistralCallID, 9
	}
	// These refuse a tool call that comes without the thinking before it.
	wantsThinking := modelNamed(sel, "deepseek", "kimi", "moonshot")

	// Distinct IDs first, so that each result finds its own call.
	out := uniqueToolCallIDs(msgs)
	renamed := make(map[string]string)
	for i, m := range out {
		switch {
		case foreign(m):
			calls := len(m.ToolCalls()) > 0
			parts := make([]message.ContentPart, 0, len(m.Parts)+1)
			if calls && wantsThinking {
				// The single space counts as thinking, and says nothing.
				text := m.ReasoningContent().Thinking
				if text == "" {
					text = " "
				}
				parts = append(parts, message.ReasoningContent{Thinking: text})
			}
			for _, part := range m.Parts {
				switch p := part.(type) {
				case message.ReasoningContent:
					continue
				case message.ToolCall:
					if !taken.MatchString(p.ID) {
						sum := sha256.Sum256([]byte(p.ID))
						renamed[p.ID] = hex.EncodeToString(sum[:])[:size]
						p.ID = renamed[p.ID]
					}
					part = p
				}
				parts = append(parts, part)
			}
			out[i].Parts = parts
		case m.Role == message.Tool:
			for j, part := range m.Parts {
				if p, ok := part.(message.ToolResult); ok && renamed[p.ToolCallID] != "" {
					p.ToolCallID = renamed[p.ToolCallID]
					out[i].Parts[j] = p
				}
			}
		}
	}
	return out
}
