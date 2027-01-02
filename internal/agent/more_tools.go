package agent

import (
	"context"
	_ "embed"
	"fmt"
	"slices"
	"strings"

	"charm.land/fantasy"

	"github.com/Altumptic/Iskro/internal/agent/tools"
	"github.com/Altumptic/Iskro/internal/config"
)

// MoreToolsName is the tool that takes out the tools a Strata level has put
// away.
const MoreToolsName = "more_tools"

//go:embed more_tools.md
var moreToolsText string

const (
	// maxTakenOut bounds how many tools one call takes out, so asking for a
	// whole server of a hundred tools doesn't undo the saving.
	maxTakenOut = 30
	// maxListedNames bounds how many names of one server the description
	// lists. The rest are found with a query.
	maxListedNames = 40
	// ridgeServerRoom and peakServerRoom are how large the MCP tools may be together, in tokens,
	// for a level to keep them out: a few small ones cost less than asking.
	ridgeServerRoom = 1000
	peakServerRoom  = 4000
)

// strataShelf is where a level puts away the tools a turn doesn't start with.
// A nil one puts nothing away.
type strataShelf struct {
	agent   *sessionAgent
	session string
	channel string
	turn    *strataTurn
}

func (a *sessionAgent) strataShelf(call SessionAgentCall) *strataShelf {
	if call.Strata == nil || !call.Strata.curated || a.isSubAgent || call.Strata.level == config.StrataSummit {
		return nil
	}
	return &strataShelf{agent: a, session: call.SessionID, channel: call.Channel, turn: call.Strata}
}

// tools returns the tools to send: those the level starts with, those the
// chat took out, and the one that takes out more.
func (s *strataShelf) tools(all []fantasy.AgentTool) []fantasy.AgentTool {
	if s == nil {
		return all
	}
	taken, _ := s.agent.takenOut.Get(s.session)
	room := int64(ridgeServerRoom)
	if s.turn.level == config.StrataPeak {
		room = peakServerRoom
	}
	var fromServers []fantasy.AgentTool
	for _, tool := range all {
		if mcpServer(tool) != "" {
			fromServers = append(fromServers, tool)
		}
	}
	keepServers := s.turn.level != config.StrataBase && toolTokens(fromServers) <= room

	var out, away []fantasy.AgentTool
	for _, tool := range all {
		name, server := tool.Info().Name, mcpServer(tool)
		switch {
		case s.startsWith(name, server), server != "" && keepServers:
			out = append(out, tool)
		case s.turn.level == config.StrataBase:
			// BASE has nothing else: a task that needs more needs RIDGE.
		default:
			away = append(away, tool)
			if slices.Contains(taken, name) {
				out = append(out, tool)
			}
		}
	}
	if len(away) > 0 {
		// The list doesn't change as tools are taken out, so the tool's
		// description stays in the prompt cache.
		out = append(out, s.moreTools(away))
	}
	return out
}

// startsWith reports whether a turn of the level has the tool from the start.
func (s *strataShelf) startsWith(name, server string) bool {
	if server != "" {
		// A channel turn answers through its server.
		return s.channel != "" && server == s.channel
	}
	switch s.turn.level {
	case config.StrataBase:
		return name == tools.ViewToolName
	case config.StrataPeak:
		return true
	}
	switch name {
	case tools.ViewToolName, tools.EditToolName, tools.BashToolName, tools.QuestionToolName:
		return true
	case AgentToolName, AgentDispatchToolName, AgentSendToolName:
		return s.turn.delegates
	}
	return false
}

// hasServer reports whether any of the tools comes from the MCP server.
func (s *strataShelf) hasServer(toolList []fantasy.AgentTool, server string) bool {
	return s == nil || slices.ContainsFunc(toolList, func(t fantasy.AgentTool) bool { return mcpServer(t) == server })
}

// mcpServer names the MCP server a tool comes from, or returns nothing.
func mcpServer(tool fantasy.AgentTool) string {
	if h, ok := tool.(*hookedTool); ok {
		tool = h.inner
	}
	if m, ok := tool.(interface{ MCP() string }); ok {
		return m.MCP()
	}
	return ""
}

// MoreToolsParams are the parameters of more_tools.
type MoreToolsParams struct {
	Names []string `json:"names,omitempty" description:"Names of tools to take out, or the name of an MCP server for all of its tools"`
	Query string   `json:"query,omitempty" description:"Words to find tools by when you don't know the name"`
}

func (s *strataShelf) moreTools(away []fantasy.AgentTool) fantasy.AgentTool {
	return fantasy.NewAgentTool(MoreToolsName, describeShelf(away),
		func(ctx context.Context, params MoreToolsParams, _ fantasy.ToolCall) (fantasy.ToolResponse, error) {
			if len(params.Names) == 0 {
				return fantasy.NewTextResponse(findTools(away, params.Query)), nil
			}
			return s.takeOut(away, params.Names), nil
		})
}

// describeShelf lists what is put away: the built-in tools with what they do,
// and the servers with the names of their tools.
func describeShelf(away []fantasy.AgentTool) string {
	var sb strings.Builder
	sb.WriteString(strings.TrimSpace(moreToolsText))
	sb.WriteString("\n")
	servers := make(map[string][]string)
	var order []string
	for _, tool := range away {
		info := tool.Info()
		server := mcpServer(tool)
		if server == "" {
			fmt.Fprintf(&sb, "\n- %s: %s", info.Name, firstSentence(info.Description, 90))
			continue
		}
		if servers[server] == nil {
			order = append(order, server)
		}
		servers[server] = append(servers[server], strings.TrimPrefix(info.Name, "mcp_"+server+"_"))
	}
	for _, server := range order {
		names := servers[server]
		more := ""
		if len(names) > maxListedNames {
			more = fmt.Sprintf(" and %d more", len(names)-maxListedNames)
			names = names[:maxListedNames]
		}
		fmt.Fprintf(&sb, "\n- MCP server %s: %s%s", server, strings.Join(names, ", "), more)
	}
	return sb.String()
}

// firstSentence shortens a tool's description to what it does.
func firstSentence(text string, limit int) string {
	text = strings.TrimSpace(text)
	if i := strings.IndexByte(text, '\n'); i > 0 {
		text = text[:i]
	}
	if i := strings.Index(text, ". "); i > 0 {
		text = text[:i]
	}
	return oneLine(strings.TrimSuffix(text, "."), limit)
}

// findTools lists the tools that have every word of the query, or that many
// of them when none has all.
func findTools(away []fantasy.AgentTool, query string) string {
	words := strings.Fields(strings.ToLower(query))
	type match struct {
		info fantasy.ToolInfo
		hits int
	}
	var found []match
	for _, tool := range away {
		info := tool.Info()
		text := strings.ToLower(info.Name + " " + info.Description)
		hits := 0
		for _, word := range words {
			if strings.Contains(text, word) {
				hits++
			}
		}
		if hits > 0 || len(words) == 0 {
			found = append(found, match{info, hits})
		}
	}
	if len(found) == 0 {
		return "No tool fits. Use other words, or go on with what you have."
	}
	slices.SortStableFunc(found, func(a, b match) int { return b.hits - a.hits })
	var sb strings.Builder
	sb.WriteString("Take one out by calling more_tools with its name:")
	for _, m := range found[:min(len(found), 20)] {
		fmt.Fprintf(&sb, "\n- %s: %s", m.info.Name, firstSentence(m.info.Description, 160))
	}
	return sb.String()
}

// takeOut gives the chat the named tools from the next step on.
func (s *strataShelf) takeOut(away []fantasy.AgentTool, names []string) fantasy.ToolResponse {
	var got, unknown []string
	full := false
	for _, want := range names {
		want = strings.TrimSpace(want)
		known := false
		for _, tool := range away {
			name, server := tool.Info().Name, mcpServer(tool)
			if name != want && (server == "" || want != server && want != strings.TrimPrefix(name, "mcp_"+server+"_")) {
				continue
			}
			known = true
			if slices.Contains(got, name) {
				continue
			}
			if len(got) == maxTakenOut {
				full = true
				break
			}
			got = append(got, name)
		}
		if !known {
			unknown = append(unknown, want)
		}
	}
	if len(got) == 0 {
		return fantasy.NewTextErrorResponse(fmt.Sprintf("There is no tool called %s here. %s", strings.Join(unknown, ", "), findTools(away, strings.Join(unknown, " "))))
	}
	s.agent.takeOut(s.session, got)

	var sb strings.Builder
	fmt.Fprintf(&sb, "Ready to call: %s.", strings.Join(got, ", "))
	if full {
		fmt.Fprintf(&sb, " That is as many as one call takes out. Name the others you need one by one.")
	}
	if len(unknown) > 0 {
		fmt.Fprintf(&sb, " There is no tool called %s.", strings.Join(unknown, ", "))
	}
	for _, tool := range away {
		server := mcpServer(tool)
		if server == "" || !slices.Contains(got, tool.Info().Name) {
			continue
		}
		if state, ok := s.agent.mcp.GetStates()[server]; ok && state.Client != nil {
			if text := strings.TrimSpace(state.Client.InitializeResult().Instructions); text != "" {
				fmt.Fprintf(&sb, "\n\nHow to use the MCP server %s:\n%s", server, clip(text, 2000))
			}
		}
		break
	}
	return fantasy.NewTextResponse(sb.String())
}

// takeOut remembers the tools a chat took out.
func (a *sessionAgent) takeOut(sessionID string, names []string) {
	before, _ := a.takenOut.Get(sessionID)
	after := slices.Clone(before)
	for _, name := range names {
		if !slices.Contains(after, name) {
			after = append(after, name)
		}
	}
	a.takenOut.Set(sessionID, after)
}
