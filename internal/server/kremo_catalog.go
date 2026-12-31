package server

import (
	"cmp"
	"context"
	"encoding/json"
	"io"
	"net/http"
	"os"
	"slices"
	"strings"
	"sync"
	"time"

	"charm.land/catwalk/v3/pkg/catwalk"
	"github.com/Altumptic/Kremo/internal/config"
	"github.com/Altumptic/Kremo/internal/modelsdev"
)

// KremoCatalogProvider is a hosted provider to choose from.
type KremoCatalogProvider struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Type    string `json:"type"`
	BaseURL string `json:"base_url,omitempty"`
	// Variables are the names in ${} in BaseURL the user has to fill in.
	Variables []string `json:"variables,omitempty"`
	// Env is the variable that holds the key by custom, and EnvSet whether
	// it is set.
	Env    string `json:"env,omitempty"`
	EnvSet bool   `json:"env_set,omitempty"`
	Doc    string `json:"doc,omitempty"`
	// SignIn says that it takes no API key but a sign-in: "aws", "google"
	// or "copilot".
	SignIn string   `json:"sign_in,omitempty"`
	Models []string `json:"models"`
}

// KremoLocalServer is a program that serves models on this computer.
type KremoLocalServer struct {
	ID      string   `json:"id"`
	Name    string   `json:"name"`
	Type    string   `json:"type"`
	BaseURL string   `json:"base_url"`
	Running bool     `json:"running"`
	Models  []string `json:"models,omitempty"`
}

// defaultAddresses are those of the providers whose entry in Catwalk only
// names a variable that overrides them.
var defaultAddresses = map[string]string{
	"anthropic": "https://api.anthropic.com",
	"openai":    "https://api.openai.com/v1",
	"gemini":    "https://generativelanguage.googleapis.com/v1beta/openai",
}

// signIns are the providers that take no API key.
var signIns = map[string]string{
	"bedrock":        "aws",
	"bedrock-europe": "aws",
	"vertexai":       "google",
	"copilot":        "copilot",
}

// sameAs names providers of models.dev that Catwalk has under another ID and
// address.
var sameAs = map[string]string{"google": "gemini", "opencode": "opencode-zen", "minimax-cn": "minimax-china"}

// localServers are the programs people run models with, at the address each
// one uses unless told otherwise. The first one that answers at an address
// names it.
var localServers = []KremoLocalServer{
	{ID: "ollama", Name: "Ollama", Type: "ollama", BaseURL: "http://localhost:11434/v1"},
	{ID: "lmstudio", Name: "LM Studio", Type: "lmstudio", BaseURL: "http://localhost:1234/v1"},
	{ID: "llamacpp", Name: "llama.cpp", Type: "llamacpp", BaseURL: "http://localhost:8080/v1"},
	{ID: "jan", Name: "Jan", Type: string(catwalk.TypeCompletions), BaseURL: "http://localhost:1337/v1"},
	{ID: "vllm", Name: "vLLM", Type: string(catwalk.TypeCompletions), BaseURL: "http://localhost:8000/v1"},
	{ID: "koboldcpp", Name: "KoboldCpp", Type: string(catwalk.TypeCompletions), BaseURL: "http://localhost:5001/v1"},
	{ID: "textgen", Name: "Text Generation WebUI", Type: string(catwalk.TypeCompletions), BaseURL: "http://localhost:5000/v1"},
	{ID: "gpt4all", Name: "GPT4All", Type: string(catwalk.TypeCompletions), BaseURL: "http://localhost:4891/v1"},
	{ID: "sglang", Name: "SGLang", Type: string(catwalk.TypeCompletions), BaseURL: "http://localhost:30000/v1"},
	{ID: "docker-models", Name: "Docker Model Runner", Type: string(catwalk.TypeCompletions), BaseURL: "http://localhost:12434/engines/v1"},
	{ID: "litellm", Name: "LiteLLM", Type: "litellm", BaseURL: "http://localhost:4000/v1"},
}

// inCatalog reports whether an ID and a key are enough to use a provider.
func inCatalog(known []catwalk.Provider, id string) bool {
	if slices.ContainsFunc(known, func(p catwalk.Provider) bool { return string(p.ID) == id }) {
		return true
	}
	p, ok := modelsdev.Get(id)
	return ok && len(p.Variables()) == 0
}

func modelIDs(models []catwalk.Model) []string {
	ids := make([]string, len(models))
	for i, m := range models {
		ids[i] = m.ID
	}
	return ids
}

// catalog joins the providers of Catwalk with those of models.dev it lacks.
func catalog(known []catwalk.Provider) []KremoCatalogProvider {
	list := make([]KremoCatalogProvider, 0, len(known)+len(modelsdev.Providers()))
	ids, endpoints := map[string]bool{}, map[string]bool{}
	for _, p := range known {
		id := string(p.ID)
		address := p.APIEndpoint
		if strings.HasPrefix(address, "$") {
			address = defaultAddresses[id]
		}
		env := strings.TrimPrefix(p.APIKey, "$")
		list = append(list, KremoCatalogProvider{
			ID: id, Name: cmp.Or(p.Name, id), Type: string(p.Type), BaseURL: address,
			Env: env, EnvSet: env != "" && os.Getenv(env) != "",
			SignIn: signIns[id], Models: modelIDs(p.Models),
		})
		ids[id] = true
		if endpoint := modelsdev.Endpoint(address); endpoint != "" {
			endpoints[endpoint] = true
		}
	}
	for _, p := range modelsdev.Providers() {
		if ids[p.ID] || ids[sameAs[p.ID]] || endpoints[modelsdev.Endpoint(p.BaseURL)] {
			continue
		}
		list = append(list, KremoCatalogProvider{
			ID: p.ID, Name: p.Name, Type: string(p.Type), BaseURL: p.BaseURL, Variables: p.Variables(),
			Env: p.Env, EnvSet: p.Env != "" && os.Getenv(p.Env) != "", Doc: p.Doc, Models: modelIDs(p.Models),
		})
	}
	slices.SortStableFunc(list, func(a, b KremoCatalogProvider) int {
		return strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	return list
}

func (c *controllerV1) handleGetKremoCatalog(w http.ResponseWriter, r *http.Request) {
	ws, err := c.backend.GetWorkspace(r.PathValue("id"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, catalog(ws.Cfg.KnownProviders()))
}

// handleGetKremoLocalServers looks for model servers on this computer.
func (c *controllerV1) handleGetKremoLocalServers(w http.ResponseWriter, r *http.Request) {
	if _, err := c.backend.GetWorkspace(r.PathValue("id")); err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, findServers(r.Context(), localServers))
}

func findServers(ctx context.Context, servers []KremoLocalServer) []KremoLocalServer {
	ctx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	found := slices.Clone(servers)
	var wg sync.WaitGroup
	for i := range found {
		wg.Go(func() { found[i].Models, found[i].Running = listModels(ctx, found[i].BaseURL) })
	}
	wg.Wait()
	return found
}

// listModels asks a server for its models. Anything else that happens to use
// the port does not answer with a list of them.
func listModels(ctx context.Context, baseURL string) ([]string, bool) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, baseURL+"/models", nil)
	if err != nil {
		return nil, false
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, false
	}
	defer resp.Body.Close()
	body, err := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	var shape struct {
		Data *json.RawMessage `json:"data"`
	}
	if err != nil || resp.StatusCode != http.StatusOK || json.Unmarshal(body, &shape) != nil || shape.Data == nil {
		return nil, false
	}
	return extractModelIDs(body), true
}

// storedKey returns the key saved for a provider, but only for its own
// address: a key never goes to a server it was not given for.
func (c *controllerV1) storedKey(workspaceID, providerID, baseURL string) string {
	ws, err := c.backend.GetWorkspace(workspaceID)
	if err != nil {
		return ""
	}
	p, ok := ws.Cfg.Config().Providers.Get(providerID)
	if !ok {
		return ""
	}
	return keyFor(p, baseURL, ws.Cfg.Resolver())
}

func keyFor(p config.ProviderConfig, baseURL string, resolver config.VariableResolver) string {
	own, err := resolver.ResolveValue(p.BaseURL)
	if err != nil {
		return ""
	}
	if own == "" {
		own = defaultAddresses[p.ID]
	}
	if own == "" || strings.TrimRight(own, "/") != strings.TrimRight(baseURL, "/") {
		return ""
	}
	key, err := resolver.ResolveValue(p.APIKey)
	if err != nil {
		return ""
	}
	return key
}
