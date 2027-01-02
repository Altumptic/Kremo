package agent

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"testing"

	"charm.land/fantasy"
	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Iskro/internal/agent/tools"
	"github.com/Altumptic/Iskro/internal/agent/tools/mcp"
	"github.com/Altumptic/Iskro/internal/compaction"
	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/csync"
	"github.com/Altumptic/Iskro/internal/message"
	"github.com/Altumptic/Iskro/internal/session"
)

// strataCall is a request as the provider gets it.
type strataCall struct {
	Model     string `json:"model"`
	Effort    string `json:"reasoning_effort"`
	MaxTokens int64  `json:"max_tokens"`
	MaxOutput int64  `json:"max_completion_tokens"`
	Messages  []struct {
		Role    string `json:"role"`
		Content any    `json:"content"`
	} `json:"messages"`
	Tools []struct {
		Function struct {
			Name        string `json:"name"`
			Description string `json:"description"`
		} `json:"function"`
	} `json:"tools"`
	size int
}

func (c strataCall) toolNames() (names []string) {
	for _, t := range c.Tools {
		names = append(names, t.Function.Name)
	}
	return names
}

func (c strataCall) text(role string) string {
	var sb strings.Builder
	for _, m := range c.Messages {
		if m.Role == role {
			fmt.Fprintln(&sb, m.Content)
		}
	}
	return sb.String()
}

// strataProvider is a provider that answers every request, calling the tool
// named in a message "call <name> <input>" first.
type strataProvider struct {
	mu    sync.Mutex
	calls []strataCall
}

func (p *strataProvider) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	var call strataCall
	var raw json.RawMessage
	_ = json.NewDecoder(r.Body).Decode(&raw)
	_ = json.Unmarshal(raw, &call)
	call.size = len(raw)
	// A title is asked for without tools and without the agent's prompt.
	title := !strings.Contains(call.text("system"), "Iskro")
	p.mu.Lock()
	if !title {
		p.calls = append(p.calls, call)
	}
	p.mu.Unlock()

	delta := `{"content":"Done."}`
	finish := "stop"
	last := call.Messages[len(call.Messages)-1]
	if text := fmt.Sprint(last.Content); last.Role == "user" && !title {
		if _, rest, ok := strings.Cut(text, "call "); ok {
			name, input, _ := strings.Cut(strings.TrimRight(rest, "]}\n")+"}", " ")
			if input == "}" {
				input = "{}"
			}
			quoted, _ := json.Marshal(input)
			delta = fmt.Sprintf(`{"tool_calls":[{"index":0,"id":"c%d","type":"function","function":{"name":%q,"arguments":%s}}]}`, len(p.calls), strings.TrimSuffix(name, "}"), quoted)
			finish = "tool_calls"
		}
	}
	w.Header().Set("Content-Type", "text/event-stream")
	fmt.Fprintf(w, "data: {\"id\":\"1\",\"object\":\"chat.completion.chunk\",\"model\":%q,\"choices\":[{\"index\":0,\"delta\":%s}]}\n\n", call.Model, delta)
	fmt.Fprintf(w, "data: {\"id\":\"1\",\"object\":\"chat.completion.chunk\",\"model\":%q,\"choices\":[{\"index\":0,\"delta\":{},\"finish_reason\":%q}],\"usage\":{\"prompt_tokens\":10,\"completion_tokens\":2,\"total_tokens\":12}}\n\ndata: [DONE]\n\n", call.Model, finish)
}

// take returns the requests since the last take.
func (p *strataProvider) take() []strataCall {
	p.mu.Lock()
	defer p.mu.Unlock()
	calls := p.calls
	p.calls = nil
	return calls
}

func newStrataChat(t *testing.T) (*coordinator, *strataProvider, string, fakeEnv) {
	t.Helper()
	provider := &strataProvider{}
	server := httptest.NewServer(provider)
	t.Cleanup(server.Close)
	env := testEnv(t)
	cfgText := fmt.Sprintf(`{
  "options": {"disable_default_providers": true, "disable_provider_auto_update": true, "language": "uk", "data_directory": %q},
  "providers": {"local": {"id": "local", "name": "Local", "type": "openai-compat", "base_url": "%s/v1", "api_key": "k", "models": [
    {"id": "strong", "name": "Strong", "context_window": 200000, "default_max_tokens": 50000,
     "can_reason": true, "reasoning_levels": ["low", "medium", "high", "xhigh"], "default_reasoning_effort": "medium"},
    {"id": "light", "name": "Light", "context_window": 200000, "default_max_tokens": 50000}]}},
  "models": {"large": {"provider": "local", "model": "strong"}, "small": {"provider": "local", "model": "light"}}
}`, filepath.ToSlash(t.TempDir()), server.URL)
	require.NoError(t, os.WriteFile(filepath.Join(env.workingDir, "iskro.json"), []byte(cfgText), 0o644))
	require.NoError(t, os.WriteFile(filepath.Join(env.workingDir, "AGENTS.md"), []byte("Use tabs.\n"+strings.Repeat("A rule of the project.\n", 2000)), 0o644))
	require.NoError(t, os.WriteFile(filepath.Join(env.workingDir, "discount.go"), []byte("package shop\n\n// applyDiscount takes a coupon.\nfunc applyDiscount(coupon string) int { return 0 }\n"), 0o644))

	cfg, err := config.Init(t.Context(), env.workingDir, "", false)
	require.NoError(t, err)
	cfg.SetupAgents()
	made, err := NewCoordinator(t.Context(), CoordinatorOptions{
		Config: cfg, Sessions: env.sessions, Messages: env.messages, Permissions: env.permissions,
		History: env.history, FileTracker: *env.filetracker, MCP: mcp.NewManager(cfg),
	})
	require.NoError(t, err)
	c := made.(*coordinator)
	stopBackgroundOnCleanup(t, c)
	sess, err := env.sessions.Create(t.Context(), "chat")
	require.NoError(t, err)
	return c, provider, sess.ID, env
}

func ask(t *testing.T, c *coordinator, sessionID, text string) {
	t.Helper()
	_, err := c.Run(t.Context(), sessionID, text)
	require.NoError(t, err)
}

// Each level sends its own model, effort, tools, prompt and limits, and with
// the levels off a request is what it always was.
func TestStrataShapesTheRequest(t *testing.T) {
	t.Parallel()
	c, provider, chat, _ := newStrataChat(t)
	opts := c.cfg.Config().Options
	send := func(level config.StrataLevel) strataCall {
		opts.Strata = level
		ask(t, c, chat, "Why does applyDiscount ignore the coupon?")
		calls := provider.take()
		require.Len(t, calls, 1)
		return calls[0]
	}

	off := send("")
	require.Equal(t, "strong", off.Model)
	require.Equal(t, "medium", off.Effort)
	require.Greater(t, len(off.Tools), 8)
	require.NotContains(t, off.text("user"), "project_fragments")
	require.NotContains(t, off.toolNames(), MoreToolsName)

	base := send(config.StrataBase)
	require.Equal(t, "light", base.Model)
	require.Empty(t, base.Effort)
	require.Equal(t, []string{"view"}, base.toolNames())
	require.EqualValues(t, 4000, max(base.MaxTokens, base.MaxOutput))
	require.LessOrEqual(t, compaction.Tokens(base.text("system")), int64(300), "the light prompt stays light")
	require.Contains(t, base.text("system"), "in Ukrainian")
	require.NotContains(t, base.text("system"), "A rule of the project")
	require.Less(t, base.size/4, 4000)

	ridge := send(config.StrataRidge)
	require.Equal(t, "strong", ridge.Model)
	require.Equal(t, "medium", ridge.Effort)
	require.ElementsMatch(t, []string{"bash", "edit", "view", MoreToolsName}, ridge.toolNames())
	require.EqualValues(t, 12000, max(ridge.MaxTokens, ridge.MaxOutput))
	require.Contains(t, ridge.text("system"), "Use tabs.")
	require.Contains(t, ridge.text("system"), "Cut to save context")
	require.Less(t, ridge.size/4, 12000)
	require.NotContains(t, ridge.text("user"), "project_fragments")

	peak := send(config.StrataPeak)
	require.Equal(t, "high", peak.Effort)
	require.EqualValues(t, 32000, max(peak.MaxTokens, peak.MaxOutput))
	require.Equal(t, off.toolNames(), peak.toolNames(), "without MCP servers there is nothing to put away")
	require.Contains(t, peak.text("system"), "STRATA-03 PEAK")
	require.Contains(t, peak.text("user"), `<fragment path="discount.go" lines="1-4">`)
	require.Less(t, peak.size/4, 32000)

	summit := send(config.StrataSummit)
	require.Equal(t, "xhigh", summit.Effort)
	require.EqualValues(t, 50000, max(summit.MaxTokens, summit.MaxOutput))
	require.Equal(t, off.toolNames(), summit.toolNames())
	require.Contains(t, summit.text("system"), "start a subagent with `agent`")

	again := send("")
	require.Equal(t, off.text("system"), again.text("system"))
}

// A level asked for one message beats the setting, and a model or an effort
// picked by hand beats the level.
func TestStrataForOneMessage(t *testing.T) {
	t.Parallel()
	c, provider, chat, _ := newStrataChat(t)
	c.cfg.Config().Options.Strata = config.StrataSummit
	send := func(req config.StrataRequest) strataCall {
		_, err := c.Run(WithStrata(t.Context(), req), chat, "hello there")
		require.NoError(t, err)
		return provider.take()[0]
	}
	require.Equal(t, "light", send(config.StrataRequest{Set: true, Level: config.StrataBase}).Model)
	off := send(config.StrataRequest{Set: true})
	require.NotContains(t, off.text("system"), "STRATA")
	kept := send(config.StrataRequest{Set: true, Level: config.StrataBase, KeepModel: true})
	require.Equal(t, "strong", kept.Model)
	require.Equal(t, "low", kept.Effort)
	effort := send(config.StrataRequest{KeepEffort: true})
	require.Equal(t, "medium", effort.Effort)
	require.Contains(t, effort.text("system"), "STRATA-04 SUMMIT")
}

// The chat stays on its own model after a level ran on another one, also in
// an Iskro that was started again.
func TestStrataLeavesTheChatsModel(t *testing.T) {
	t.Parallel()
	c, provider, chat, _ := newStrataChat(t)
	c.cfg.Config().Options.Strata = config.StrataBase
	ask(t, c, chat, "hello there")
	require.Equal(t, "light", provider.take()[0].Model)
	last, err := c.lastReplyModel(t.Context(), chat)
	require.NoError(t, err)
	require.Equal(t, config.SelectedModel{Provider: "local", Model: "strong"}, last)
}

// A tool taken out of the shelf runs in the next step and stays for the chat.
func TestStrataTakesToolsOut(t *testing.T) {
	t.Parallel()
	c, provider, chat, _ := newStrataChat(t)
	c.cfg.Config().Options.Strata = config.StrataRidge
	ask(t, c, chat, `call more_tools {"names":["grep","todos"]}`)
	calls := provider.take()
	require.Len(t, calls, 2)
	require.NotContains(t, calls[0].toolNames(), "grep")
	require.Contains(t, calls[1].toolNames(), "grep")
	require.Contains(t, calls[1].toolNames(), "todos")
	require.Contains(t, calls[1].text("tool"), "Ready to call: grep, todos.")
	shelf := func(call strataCall) string {
		for _, tool := range call.Tools {
			if tool.Function.Name == MoreToolsName {
				return tool.Function.Description
			}
		}
		return ""
	}
	require.Contains(t, shelf(calls[0]), "- grep: ")
	require.Equal(t, shelf(calls[0]), shelf(calls[1]), "the description stays in the cache")

	ask(t, c, chat, "and now?")
	require.Contains(t, provider.take()[0].toolNames(), "grep")

	// Another chat starts from the level's own tools.
	other, err := c.sessions.Create(t.Context(), "other")
	require.NoError(t, err)
	ask(t, c, other.ID, "hello there")
	require.NotContains(t, provider.take()[0].toolNames(), "grep")
}

// The plan agent keeps its prompt and its tools: they are what makes it one.
func TestStrataLeavesThePlanAgentItsTools(t *testing.T) {
	t.Parallel()
	c, provider, chat, _ := newStrataChat(t)
	require.NoError(t, c.SetMainAgent(config.AgentPlan))
	ask(t, c, chat, "plan it for me")
	off := provider.take()[0]
	c.cfg.Config().Options.Strata = config.StrataBase
	ask(t, c, chat, "plan it for me")
	base := provider.take()[0]
	require.Equal(t, off.toolNames(), base.toolNames())
	require.Contains(t, base.text("system"), "plan mode")
	require.Equal(t, "light", base.Model)
}

// A long chat reaches the light levels as a state that fits.
func TestStrataFoldsOldMessages(t *testing.T) {
	t.Parallel()
	c, provider, chat, env := newStrataChat(t)
	add := func(role message.MessageRole, parts ...message.ContentPart) {
		_, err := env.messages.Create(t.Context(), chat, message.CreateMessageParams{Role: role, Parts: parts, Provider: "local", Model: "strong"})
		require.NoError(t, err)
	}
	for i := range 20 {
		id := fmt.Sprintf("edit-%d", i)
		add(message.User, message.TextContent{Text: fmt.Sprintf("request number %d", i)})
		add(message.Assistant, message.ToolCall{ID: id, Name: "edit", Input: fmt.Sprintf(`{"file_path":"pkg/file%d.go"}`, i), Finished: true}, message.Finish{Reason: message.FinishReasonToolUse})
		add(message.Tool, message.ToolResult{ToolCallID: id, Name: "edit", Content: strings.Repeat("output ", 800), IsError: i == 11})
		add(message.Assistant, message.TextContent{Text: fmt.Sprintf("answer number %d", i)}, message.Finish{Reason: message.FinishReasonEndTurn})
	}
	c.cfg.Config().Options.Strata = config.StrataRidge
	ask(t, c, chat, "what did we change?")
	call := provider.take()[0]
	require.Less(t, call.size/4, 12000)
	state := call.text("user")
	require.Contains(t, state, "<chat_state>")
	require.Contains(t, state, "- request number 10")
	require.Contains(t, state, "- pkg/file5.go")
	require.NotContains(t, state, "pkg/file11.go", "a change that failed is not one")
	require.Contains(t, call.text("assistant"), "answer number 19")
	require.NotContains(t, call.text("assistant"), "answer number 3")
}

func TestFitHistoryKeepsWhatFits(t *testing.T) {
	t.Parallel()
	turn := &strataTurn{level: config.StrataRidge, limits: config.StrataRidge.Limits()}
	short := []message.Message{{Role: message.User, Parts: []message.ContentPart{message.TextContent{Text: "hi"}}}}
	kept, state := turn.fitHistory(short, nil, 1000)
	require.Equal(t, short, kept)
	require.Empty(t, state)

	// One message larger than the budget is folded too, with what it asked.
	huge := []message.Message{
		{Role: message.User, Parts: []message.ContentPart{message.TextContent{Text: "count them " + strings.Repeat("слово ", 9000)}}},
		{Role: message.Assistant, Parts: []message.ContentPart{message.TextContent{Text: strings.Repeat("result ", 9000)}}},
	}
	kept, state = turn.fitHistory(huge, []session.Todo{{Content: "Finish", Status: session.TodoStatusInProgress}}, 1000)
	require.Empty(t, kept)
	require.Contains(t, state, "- count them")
	require.Contains(t, state, "- [in_progress] Finish")
	require.Less(t, compaction.Tokens(state), int64(1000))

	var off *strataTurn
	kept, state = off.fitHistory(huge, nil, off.historyBudget(nil, "", ""))
	require.Equal(t, huge, kept)
	require.Empty(t, state)
}

func toolStep(id, name, output string) []fantasy.Message {
	return []fantasy.Message{
		{Role: fantasy.MessageRoleAssistant, Content: []fantasy.MessagePart{fantasy.ToolCallPart{ToolCallID: id, ToolName: name, Input: "{}"}}},
		{Role: fantasy.MessageRoleTool, Content: []fantasy.MessagePart{fantasy.ToolResultPart{ToolCallID: id, Output: fantasy.ToolResultOutputContentText{Text: output}}}},
	}
}

// A long turn puts its oldest outputs away, in strides, and never the ones it
// works with or can't get again.
func TestStepTrimmer(t *testing.T) {
	t.Parallel()
	output := strings.Repeat("line of output\n", 200)
	messages := toolStep("ask", tools.QuestionToolName, output)
	for i := range 12 {
		messages = append(messages, toolStep(fmt.Sprintf("c%d", i), "bash", output)...)
	}
	text := func(m fantasy.Message) string {
		result, _ := fantasy.AsMessagePart[fantasy.ToolResultPart](m.Content[0])
		out, _ := fantasy.AsToolResultOutputType[fantasy.ToolResultOutputContentText](result.Output)
		return out.Text
	}
	trimmer := &stepTrimmer{budget: 5000}
	first := trimmer.trim(messages)
	require.Equal(t, output, text(first[1]), "the user's answer stays")
	require.Equal(t, putAwayNote, text(first[3]))
	require.Equal(t, output, text(first[len(first)-1]))
	require.Equal(t, output, text(messages[3]), "the messages handed in are not changed")

	before := trimmer.before
	next := trimmer.trim(append(slices.Clone(messages), toolStep("new", "bash", output)...))
	require.Equal(t, before, trimmer.before, "one more step leaves the beginning as it was")
	require.Equal(t, first[:before], next[:before])

	var off *stepTrimmer
	require.Equal(t, messages, off.trim(messages))
}

type fakeServerTool struct {
	fantasy.AgentTool
	server string
}

func (f fakeServerTool) MCP() string { return f.server }

func serverTools(server string, n int, description string) (out []fantasy.AgentTool) {
	for i := range n {
		out = append(out, fakeServerTool{server: server, AgentTool: fantasy.NewAgentTool(fmt.Sprintf("mcp_%s_tool%d", server, i), description, nilTool)})
	}
	return out
}

func testShelf(t *testing.T, level config.StrataLevel, channel string) *strataShelf {
	t.Helper()
	agent := &sessionAgent{takenOut: csync.NewMap[string, []string](), mcp: mcp.NewManager(nil)}
	return agent.strataShelf(SessionAgentCall{SessionID: "s", Channel: channel, Strata: &strataTurn{level: level, limits: level.Limits(), curated: true}})
}

// Servers wait on the shelf once their tools weigh more than asking for them.
func TestStrataShelvesServers(t *testing.T) {
	t.Parallel()
	all := append([]fantasy.AgentTool{fantasy.NewAgentTool("view", "Read a file.", nilTool)}, serverTools("github", 100, strings.Repeat("Works with issues. ", 20))...)
	all = append(all, serverTools("signal", 1, "Sends a message.")...)

	shelf := testShelf(t, config.StrataPeak, "")
	require.Equal(t, []string{"view", MoreToolsName}, toolNames(shelf.tools(all)))
	description := shelf.tools(all)[1].Info().Description
	require.Contains(t, description, "- MCP server github: tool0, tool1")
	require.Contains(t, description, "and 60 more")
	require.Less(t, compaction.Tokens(description), int64(600))

	// A whole server comes out at once, up to a limit.
	result := shelf.takeOut(all[1:], []string{"github"})
	require.False(t, result.IsError)
	require.Len(t, shelf.tools(all), 2+maxTakenOut)
	require.True(t, shelf.hasServer(shelf.tools(all), "github"))
	require.False(t, shelf.hasServer(shelf.tools(all), "signal"))
	require.True(t, shelf.takeOut(all[1:], []string{"nothing"}).IsError)

	// A few small tools are cheaper to keep than to ask for.
	small := append(all[:1:1], serverTools("notes", 3, "Keeps notes.")...)
	require.NotContains(t, toolNames(testShelf(t, config.StrataPeak, "").tools(small)), MoreToolsName)
	require.Equal(t, []string{"view"}, toolNames(testShelf(t, config.StrataBase, "").tools(small)))

	// A message from a channel can always be answered there.
	require.Equal(t, []string{"view", "mcp_signal_tool0"}, toolNames(testShelf(t, config.StrataBase, "signal").tools(all)))
	require.Nil(t, testShelf(t, config.StrataSummit, ""))
}

func nilTool(context.Context, struct{}, fantasy.ToolCall) (fantasy.ToolResponse, error) {
	return fantasy.ToolResponse{}, nil
}
