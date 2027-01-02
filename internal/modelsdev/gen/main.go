// Command gen writes providers.json.gz from the models.dev catalog, or from
// a downloaded copy of its api.json named as the argument.
package main

import (
	"cmp"
	"compress/gzip"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"slices"
	"strings"

	"charm.land/catwalk/v3/pkg/catwalk"
	"github.com/Altumptic/Iskro/internal/modelsdev"
)

const source = "https://models.dev/api.json"

type model struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	ToolCall   bool   `json:"tool_call"`
	Status     string `json:"status"`
	Modalities struct {
		Input  []string `json:"input"`
		Output []string `json:"output"`
	} `json:"modalities"`
	Limit struct {
		Context int64 `json:"context"`
		Output  int64 `json:"output"`
	} `json:"limit"`
	Cost struct {
		Input      float64 `json:"input"`
		Output     float64 `json:"output"`
		CacheRead  float64 `json:"cache_read"`
		CacheWrite float64 `json:"cache_write"`
	} `json:"cost"`
	// Provider is set on a model that speaks another protocol than the rest.
	Provider *struct {
		NPM string `json:"npm"`
	} `json:"provider"`
}

type provider struct {
	ID     string           `json:"id"`
	Name   string           `json:"name"`
	NPM    string           `json:"npm"`
	API    string           `json:"api"`
	Doc    string           `json:"doc"`
	Env    []string         `json:"env"`
	Models map[string]model `json:"models"`
}

// types maps the SDK a provider is used with onto the protocol it speaks.
// Providers with an SDK of their own need more than an address and a key.
var types = map[string]catwalk.Type{
	"@ai-sdk/openai-compatible":   catwalk.TypeCompletions,
	"@openrouter/ai-sdk-provider": catwalk.TypeCompletions,
	"@ai-sdk/openai":              catwalk.TypeResponses,
	"@ai-sdk/anthropic":           catwalk.TypeMessages,
}

// addresses are the OpenAI-compatible addresses of providers that models.dev
// lists with an SDK of their own.
var addresses = map[string]string{
	"cohere":     "https://api.cohere.ai/compatibility/v1",
	"deepinfra":  "https://api.deepinfra.com/v1/openai",
	"togetherai": "https://api.together.xyz/v1",
	"groq":       "https://api.groq.com/openai/v1",
	"mistral":    "https://api.mistral.ai/v1",
	"xai":        "https://api.x.ai/v1",
	"cerebras":   "https://api.cerebras.ai/v1",
}

// signIn are providers that take no API key.
var signIn = []string{"github-copilot"}

// maxOutput bounds the answer a model is asked for by default.
const maxOutput = 32_768

func convert(p provider) (modelsdev.Provider, bool) {
	out := modelsdev.Provider{
		// A dot would split the ID into two keys of the config.
		ID: strings.ReplaceAll(p.ID, ".", "-"), Name: p.Name, Doc: p.Doc,
		Type: types[p.NPM], BaseURL: p.API,
	}
	if address, ok := addresses[p.ID]; ok {
		out.Type, out.BaseURL = catwalk.TypeCompletions, address
	}
	if out.Type == "" || out.BaseURL == "" || slices.Contains(signIn, p.ID) ||
		strings.Contains(out.BaseURL, "://127.0.0.1") || strings.Contains(out.BaseURL, "://localhost") {
		return out, false
	}
	if out.Type == catwalk.TypeMessages {
		// The client adds the version itself.
		out.BaseURL = strings.TrimSuffix(strings.TrimSuffix(out.BaseURL, "/"), "/v1")
	}
	inURL := out.Variables()
	for _, name := range p.Env {
		if !slices.Contains(inURL, name) {
			out.Env = name
			break
		}
	}
	for id, m := range p.Models {
		if !m.ToolCall || m.Status == "deprecated" || !slices.Contains(m.Modalities.Output, "text") ||
			(m.Provider != nil && m.Provider.NPM != "" && m.Provider.NPM != p.NPM) {
			continue
		}
		limit := min(cmp.Or(m.Limit.Output, maxOutput), maxOutput)
		if m.Limit.Context > 0 {
			limit = min(limit, m.Limit.Context/4)
		}
		out.Models = append(out.Models, catwalk.Model{
			ID: id, Name: cmp.Or(m.Name, id),
			ContextWindow: m.Limit.Context, DefaultMaxTokens: limit,
			Pricing: catwalk.Pricing{
				Input: m.Cost.Input, Output: m.Cost.Output,
				CacheCreate: m.Cost.CacheWrite, CacheHit: m.Cost.CacheRead,
			},
			Capabilities: catwalk.Capabilities{Vision: slices.Contains(m.Modalities.Input, "image")},
		})
	}
	slices.SortFunc(out.Models, func(a, b catwalk.Model) int { return strings.Compare(a.ID, b.ID) })
	return out, len(out.Models) > 0
}

func read() (io.ReadCloser, error) {
	if len(os.Args) > 1 {
		return os.Open(os.Args[1])
	}
	resp, err := http.Get(source)
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		resp.Body.Close()
		return nil, fmt.Errorf("%s: %s", source, resp.Status)
	}
	return resp.Body, nil
}

func run() error {
	in, err := read()
	if err != nil {
		return err
	}
	defer in.Close()
	var all map[string]provider
	if err := json.NewDecoder(in).Decode(&all); err != nil {
		return err
	}
	var list []modelsdev.Provider
	models := 0
	for _, p := range all {
		if converted, ok := convert(p); ok {
			list = append(list, converted)
			models += len(converted.Models)
		}
	}
	slices.SortFunc(list, func(a, b modelsdev.Provider) int {
		return cmp.Or(strings.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)), strings.Compare(a.ID, b.ID))
	})
	out, err := os.Create("providers.json.gz")
	if err != nil {
		return err
	}
	defer out.Close()
	w, err := gzip.NewWriterLevel(out, gzip.BestCompression)
	if err != nil {
		return err
	}
	if err := json.NewEncoder(w).Encode(list); err != nil {
		return err
	}
	fmt.Printf("%d providers, %d models\n", len(list), models)
	return w.Close()
}

func main() {
	if err := run(); err != nil {
		log.Fatal(err)
	}
}
