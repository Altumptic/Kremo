package agent

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/message"
	"github.com/stretchr/testify/require"
	"github.com/tidwall/gjson"
)

var otherModel = config.SelectedModel{Provider: "other", Model: "other-model"}

// modelServer serves chat completions. answer gets the number of a request,
// titles aside, and returns whether to reply with a tool call.
func modelServer(t *testing.T, answer func(n int) bool) (url string, requests func() []string) {
	t.Helper()
	var mu sync.Mutex
	var bodies []string
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		raw, _ := io.ReadAll(r.Body)
		body, tool := string(raw), false
		if !strings.Contains(body, "Generate a concise title") {
			mu.Lock()
			bodies = append(bodies, body)
			n := len(bodies)
			mu.Unlock()
			tool = answer(n)
		}
		const chunk = `{"id":"c","object":"chat.completion.chunk","created":0,"model":"m","choices":[{"index":0,"delta":%s,"finish_reason":%s}]}`
		w.Header().Set("Content-Type", "text/event-stream")
		if tool {
			fmt.Fprintf(w, "data: "+chunk+"\n\n", `{"role":"assistant","tool_calls":[{"index":0,"id":"functions.iskro_info:0","type":"function","function":{"name":"iskro_info","arguments":"{}"}}]}`, "null")
			fmt.Fprintf(w, "data: "+chunk+"\n\n", `{}`, `"tool_calls"`)
		} else {
			fmt.Fprintf(w, "data: "+chunk+"\n\n", `{"role":"assistant","content":"done"}`, "null")
			fmt.Fprintf(w, "data: "+chunk+"\n\n", `{}`, `"stop"`)
		}
		fmt.Fprint(w, "data: [DONE]\n\n")
	}))
	t.Cleanup(srv.Close)
	return srv.URL, func() []string {
		mu.Lock()
		defer mu.Unlock()
		return append([]string(nil), bodies...)
	}
}

// A chat moved to another model in the middle of a task goes on with that
// model, which sees what was done and is told to finish it.
func TestTaskIsHandedOverToTheNewModel(t *testing.T) {
	t.Parallel()
	var coord *coordinator
	var id string
	url, requests := modelServer(t, func(n int) bool {
		if n == 1 {
			_ = coord.SetSessionModel(t.Context(), id, otherModel)
		}
		return n <= 2
	})
	coord, env := newProviderCoordinator(t, url)
	sess, err := env.sessions.Create(t.Context(), "moved")
	require.NoError(t, err)
	id = sess.ID

	_, err = coord.run(t.Context(), nil, nil, id, "look around")
	require.NoError(t, err)

	sent := requests()
	require.Len(t, sent, 3, "one step before the move and two after it")
	require.Equal(t, "mock-reasoner", gjson.Get(sent[0], "model").String())
	for _, body := range sent[1:] {
		require.Equal(t, "other-model", gjson.Get(body, "model").String())
		require.Contains(t, body, "large = mock-reasoner", "the result of the first step")
		require.Contains(t, body, "The task was: `look around`")
	}

	msgs, err := env.messages.List(t.Context(), id)
	require.NoError(t, err)
	var shown, models []string
	for _, m := range msgs {
		switch m.Role {
		case message.User:
			if !m.Content().Hidden {
				shown = append(shown, m.Content().Text)
			}
		case message.Assistant:
			models = append(models, m.Model)
		}
	}
	require.Equal(t, []string{"look around"}, shown)
	require.Equal(t, []string{"mock-reasoner", "other-model", "other-model"}, models)
}

// A move to a model that answers nothing new leaves a finished turn finished.
func TestFinishedTurnIsNotHandedOver(t *testing.T) {
	t.Parallel()
	var coord *coordinator
	var id string
	url, requests := modelServer(t, func(int) bool {
		_ = coord.SetSessionModel(t.Context(), id, otherModel)
		return false
	})
	coord, env := newProviderCoordinator(t, url)
	sess, err := env.sessions.Create(t.Context(), "finished")
	require.NoError(t, err)
	id = sess.ID

	_, err = coord.run(t.Context(), nil, nil, id, "hi")
	require.NoError(t, err)
	require.Len(t, requests(), 1)
}

// A prompt that waits in the queue runs on the model picked meanwhile.
func TestQueuedPromptFollowsTheNewModel(t *testing.T) {
	t.Parallel()
	started, goOn := make(chan struct{}), make(chan struct{})
	url, requests := modelServer(t, func(n int) bool {
		if n == 1 {
			close(started)
			<-goOn
		}
		return false
	})
	coord, env := newProviderCoordinator(t, url)
	sess, err := env.sessions.Create(t.Context(), "queued")
	require.NoError(t, err)

	done := make(chan error, 1)
	go func() {
		_, err := coord.run(t.Context(), nil, nil, sess.ID, "first")
		done <- err
	}()
	<-started
	_, err = coord.run(WithRunID(t.Context(), "second"), nil, nil, sess.ID, "second")
	require.NoError(t, err)
	require.NoError(t, coord.SetSessionModel(t.Context(), sess.ID, otherModel))
	close(goOn)
	select {
	case err := <-done:
		require.NoError(t, err)
	case <-time.After(30 * time.Second):
		t.Fatal("the queued prompt did not run")
	}

	sent := requests()
	require.Len(t, sent, 2)
	require.Equal(t, "mock-reasoner", gjson.Get(sent[0], "model").String())
	require.Equal(t, "other-model", gjson.Get(sent[1], "model").String())
}

// A chat whose provider was removed goes on with the default model.
func TestChatLeavesARemovedModel(t *testing.T) {
	t.Parallel()
	c, _ := newOverrideTestCoordinator(t)
	require.NoError(t, c.SetSessionModel(t.Context(), "s", otherModel))
	require.Equal(t, "other-model", sessionModelID(t, c, "s"))

	c.cfg.Config().Providers.Del("other")
	require.Equal(t, "mock-reasoner", sessionModelID(t, c, "s"))
}

func TestForeignHistory(t *testing.T) {
	t.Parallel()
	const kimiID = "functions.bash:0"
	msgs := []message.Message{
		{Role: message.User, Parts: []message.ContentPart{message.TextContent{Text: "go"}}},
		{Role: message.Assistant, Provider: "anthropic", Parts: []message.ContentPart{
			message.ReasoningContent{Thinking: "hm", Signature: "signed"},
			message.TextContent{Text: "on it"},
			message.ToolCall{ID: kimiID, Name: "bash", Finished: true},
		}},
		{Role: message.Tool, Parts: []message.ContentPart{message.ToolResult{ToolCallID: kimiID, Content: "ok"}}},
	}
	for name, tt := range map[string]struct {
		to       config.SelectedModel
		thinking string
		id       string
	}{
		"same provider": {config.SelectedModel{Provider: "anthropic", Model: "claude"}, "hm", `^functions\.bash:0$`},
		"openai":        {config.SelectedModel{Provider: "openai", Model: "gpt"}, "", `^[0-9a-f]{24}$`},
		"mistral":       {config.SelectedModel{Provider: "mistral", Model: "mistral-large"}, "", `^[0-9a-f]{9}$`},
		"deepseek":      {config.SelectedModel{Provider: "deepseek", Model: "deepseek-v4-pro"}, "hm", `^[0-9a-f]{24}$`},
	} {
		t.Run(name, func(t *testing.T) {
			t.Parallel()
			out := foreignHistory(msgs, tt.to)
			reply := out[1]
			require.Equal(t, tt.thinking, reply.ReasoningContent().Thinking)
			if tt.to.Provider != "anthropic" {
				require.Empty(t, reply.ReasoningContent().Signature)
			}
			require.Equal(t, "on it", reply.Content().Text)
			require.Regexp(t, tt.id, reply.ToolCalls()[0].ID)
			require.Equal(t, reply.ToolCalls()[0].ID, out[2].ToolResults()[0].ToolCallID)
			require.Equal(t, kimiID, msgs[1].ToolCalls()[0].ID, "the stored message stays as it is")
			require.Equal(t, kimiID, msgs[2].ToolResults()[0].ToolCallID)
		})
	}
}
