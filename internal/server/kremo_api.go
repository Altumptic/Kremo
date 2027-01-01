package server

import (
	"bufio"
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"

	"charm.land/catwalk/v3/pkg/catwalk"
	"github.com/Altumptic/Kremo/internal/commands"
	"github.com/Altumptic/Kremo/internal/config"
	kremolog "github.com/Altumptic/Kremo/internal/log"
	"github.com/Altumptic/Kremo/internal/mcpregistry"
	"github.com/Altumptic/Kremo/internal/skills"
	"github.com/Altumptic/Kremo/internal/subagents"
)

// kremoSafeName has no dot: names become segments of dotted config keys.
var kremoSafeName = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$`)

// KremoProviderRequest describes a provider upsert payload from the Desktop UI.
type KremoProviderRequest struct {
	ID   string `json:"id"`
	Name string `json:"name,omitempty"`
	Type string `json:"type,omitempty"`
	// BaseURL may be left out for a provider of the catalog.
	BaseURL      string            `json:"base_url,omitempty"`
	APIKey       string            `json:"api_key,omitempty"`
	Disable      bool              `json:"disable,omitempty"`
	ExtraHeaders map[string]string `json:"extra_headers,omitempty"`
	Models       []catwalk.Model   `json:"models,omitempty"`
}

// KremoPingRequest describes a provider connectivity/healthcheck request.
type KremoPingRequest struct {
	// ID names a provider whose stored key is used when APIKey is empty and
	// the address is still its own.
	ID           string            `json:"id,omitempty"`
	BaseURL      string            `json:"base_url"`
	APIKey       string            `json:"api_key,omitempty"`
	Type         string            `json:"type,omitempty"`
	ExtraHeaders map[string]string `json:"extra_headers,omitempty"`
}

// KremoPingResponse reports the outcome of pinging a provider endpoint.
type KremoPingResponse struct {
	OK         bool     `json:"ok"`
	StatusCode int      `json:"status_code,omitempty"`
	LatencyMs  int64    `json:"latency_ms"`
	Models     []string `json:"models,omitempty"`
	Error      string   `json:"error,omitempty"`
}

// KremoMCPRequest describes an MCP server upsert payload from the Desktop UI.
type KremoMCPRequest struct {
	Name        string            `json:"name"`
	Type        string            `json:"type"`
	Command     string            `json:"command,omitempty"`
	Args        []string          `json:"args,omitempty"`
	Env         map[string]string `json:"env,omitempty"`
	URL         string            `json:"url,omitempty"`
	Headers     map[string]string `json:"headers,omitempty"`
	Disabled    bool              `json:"disabled,omitempty"`
	Timeout     int               `json:"timeout,omitempty"`
	Sessionless *bool             `json:"sessionless,omitempty"`
	OAuth       bool              `json:"oauth,omitempty"`
	// Server is an entry of the catalog to connect instead of the fields
	// above, and Values what the user filled in for its inputs.
	Server *mcpregistry.Server `json:"server,omitempty"`
	Values map[string]string   `json:"values,omitempty"`
}

// KremoMCPSaved tells what became of a saved MCP server.
type KremoMCPSaved struct {
	OK   bool   `json:"ok"`
	Name string `json:"name"`
	// SignIn reports that the server waits for the user to sign in.
	SignIn bool `json:"sign_in,omitempty"`
}

// KremoLogsResponse returns tail lines from the active server log file.
type KremoLogsResponse struct {
	Path  string   `json:"path"`
	Lines []string `json:"lines"`
}

// KremoSkillRequest writes a local SKILL.md file for the workspace or globally.
type KremoSkillRequest struct {
	Name        string `json:"name"`
	Description string `json:"description,omitempty"`
	Content     string `json:"content"`
	Scope       string `json:"scope,omitempty"` // "project" (default) or "global"
}

// handlePostKremoProvider creates or updates a custom/local provider in global config.
func (c *controllerV1) handlePostKremoProvider(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	req, ok := decodeJSON[KremoProviderRequest](c, w, r)
	if !ok {
		return
	}
	req.ID = strings.TrimSpace(req.ID)
	req.BaseURL = strings.TrimSpace(req.BaseURL)
	if !kremoSafeName.MatchString(req.ID) {
		jsonError(w, http.StatusBadRequest, "invalid provider id (use alphanumeric, _, -)")
		return
	}
	if req.BaseURL != "" && !strings.HasPrefix(req.BaseURL, "http://") && !strings.HasPrefix(req.BaseURL, "https://") {
		jsonError(w, http.StatusBadRequest, "base_url must start with http:// or https://")
		return
	}
	ws, err := c.backend.GetWorkspace(id)
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	if req.BaseURL == "" && !inCatalog(ws.Cfg.KnownProviders(), req.ID) {
		jsonError(w, http.StatusBadRequest, "base_url is required")
		return
	}
	// Fields are written one by one so that whatever the request leaves out,
	// the stored API key above all, survives an edit.
	prefix := "providers." + req.ID + "."
	fields := map[string]any{
		prefix + "id":      req.ID,
		prefix + "disable": req.Disable,
	}
	if req.BaseURL != "" {
		fields[prefix+"base_url"] = req.BaseURL
		if !slices.ContainsFunc(ws.Cfg.KnownProviders(), func(p catwalk.Provider) bool { return string(p.ID) == req.ID }) {
			fields[prefix+"name"] = cmp.Or(strings.TrimSpace(req.Name), req.ID)
			fields[prefix+"type"] = config.NormalizeProviderType(catwalk.Type(cmp.Or(strings.TrimSpace(req.Type), string(catwalk.TypeCompletions))))
		}
	}
	if req.APIKey != "" {
		fields[prefix+"api_key"] = req.APIKey
	}
	if len(req.ExtraHeaders) > 0 {
		fields[prefix+"extra_headers"] = req.ExtraHeaders
	}
	if len(req.Models) > 0 {
		fields[prefix+"models"] = req.Models
	}
	if err := ws.Cfg.SetConfigFields(config.ScopeGlobal, fields); err != nil {
		c.handleError(w, r, err)
		return
	}
	if err := c.backend.ReloadConfig(r.Context()); err != nil {
		c.handleError(w, r, err)
		return
	}
	// Loading drops a provider with no models, which would otherwise look
	// like a successful save of an entry that never shows up.
	if _, ok := ws.Cfg.Config().Providers.Get(req.ID); !ok && !req.Disable {
		if req.BaseURL == "" {
			jsonError(w, http.StatusBadRequest, "this provider needs an API key")
			return
		}
		jsonError(w, http.StatusBadRequest, "no models could be discovered; add at least one model ID")
		return
	}
	jsonEncode(w, map[string]any{"ok": true, "id": req.ID})
}

// reloadAfterDelete puts a deletion into force. The entry is gone whatever
// comes of it: with the last provider deleted, say, no agent can be built.
func (c *controllerV1) reloadAfterDelete(ctx context.Context) {
	if err := c.backend.ReloadConfig(ctx); err != nil {
		slog.Warn("Failed to reload config after a deletion", "error", err)
	}
}

// handleDeleteKremoProvider removes a provider entry from global config.
func (c *controllerV1) handleDeleteKremoProvider(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	providerID := strings.TrimSpace(r.PathValue("provider"))
	if !kremoSafeName.MatchString(providerID) {
		jsonError(w, http.StatusBadRequest, "invalid provider id")
		return
	}
	ws, err := c.backend.GetWorkspace(id)
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	if err := ws.Cfg.RemoveConfigField(config.ScopeGlobal, "providers."+providerID); err != nil {
		c.handleError(w, r, err)
		return
	}
	c.reloadAfterDelete(r.Context())
	jsonEncode(w, map[string]any{"ok": true, "id": providerID})
}

// handlePostKremoProviderPing probes an OpenAI- or Anthropic-compatible endpoint
// (including plain HTTP localhost endpoints like Ollama and LM Studio).
func (c *controllerV1) handlePostKremoProviderPing(w http.ResponseWriter, r *http.Request) {
	req, ok := decodeJSON[KremoPingRequest](c, w, r)
	if !ok {
		return
	}
	baseURL := strings.TrimRight(strings.TrimSpace(req.BaseURL), "/")
	if baseURL == "" || (!strings.HasPrefix(baseURL, "http://") && !strings.HasPrefix(baseURL, "https://")) {
		jsonEncode(w, KremoPingResponse{OK: false, Error: "base_url must start with http:// or https://"})
		return
	}

	probeURL := baseURL + "/models"
	isAnthropic := config.NormalizeProviderType(catwalk.Type(strings.ToLower(req.Type))) == catwalk.TypeMessages
	if req.APIKey == "" && req.ID != "" {
		req.APIKey = c.storedKey(r.PathValue("id"), req.ID, baseURL)
	}
	if isAnthropic && !strings.HasSuffix(baseURL, "/v1") {
		probeURL = baseURL + "/v1/models"
	}

	ctx, cancel := context.WithTimeout(r.Context(), 5*time.Second)
	defer cancel()

	client := &http.Client{Timeout: 5 * time.Second}
	doProbe := func(target string) (*http.Response, int64, error) {
		start := time.Now()
		httpReq, err := http.NewRequestWithContext(ctx, http.MethodGet, target, nil)
		if err != nil {
			return nil, 0, err
		}
		if req.APIKey != "" {
			if isAnthropic {
				httpReq.Header.Set("x-api-key", req.APIKey)
				httpReq.Header.Set("anthropic-version", "2023-06-01")
			} else {
				httpReq.Header.Set("Authorization", "Bearer "+req.APIKey)
			}
		}
		for k, v := range req.ExtraHeaders {
			if k != "" && v != "" {
				httpReq.Header.Set(k, v)
			}
		}
		resp, err := client.Do(httpReq)
		return resp, time.Since(start).Milliseconds(), err
	}

	resp, latency, err := doProbe(probeURL)
	if err == nil && resp.StatusCode == http.StatusNotFound && !isAnthropic && !strings.HasSuffix(baseURL, "/v1") {
		_, _ = io.Copy(io.Discard, resp.Body)
		_ = resp.Body.Close()
		resp, latency, err = doProbe(baseURL + "/v1/models")
	}
	if err != nil {
		jsonEncode(w, KremoPingResponse{OK: false, LatencyMs: latency, Error: err.Error()})
		return
	}
	defer resp.Body.Close()

	body, _ := io.ReadAll(io.LimitReader(resp.Body, 2<<20))
	if resp.StatusCode >= 400 {
		jsonEncode(w, KremoPingResponse{
			OK:         false,
			StatusCode: resp.StatusCode,
			LatencyMs:  latency,
			Error:      fmt.Sprintf("HTTP %d: %s", resp.StatusCode, strings.TrimSpace(string(body[:min(len(body), 240)]))),
		})
		return
	}

	models := extractModelIDs(body)
	jsonEncode(w, KremoPingResponse{
		OK:         true,
		StatusCode: resp.StatusCode,
		LatencyMs:  latency,
		Models:     models,
	})
}

func extractModelIDs(body []byte) []string {
	var parsed struct {
		Data []struct {
			ID string `json:"id"`
		} `json:"data"`
		Models []struct {
			Name string `json:"name"`
			ID   string `json:"id"`
		} `json:"models"`
	}
	if err := json.Unmarshal(body, &parsed); err != nil {
		return nil
	}
	out := make([]string, 0, len(parsed.Data)+len(parsed.Models))
	for _, m := range parsed.Data {
		if m.ID != "" {
			out = append(out, m.ID)
		}
	}
	for _, m := range parsed.Models {
		id := cmp.Or(m.ID, m.Name)
		if id != "" && !slices.Contains(out, id) {
			out = append(out, id)
		}
	}
	return out
}

// handlePostKremoMCP creates or updates an MCP server (stdio, http, sse) in global config.
func (c *controllerV1) handlePostKremoMCP(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	req, ok := decodeJSON[KremoMCPRequest](c, w, r)
	if !ok {
		return
	}
	name := strings.TrimSpace(req.Name)
	if !kremoSafeName.MatchString(name) {
		jsonError(w, http.StatusBadRequest, "invalid MCP server name (use alphanumeric, _, -)")
		return
	}
	cfg := config.MCPConfig{
		Type:    config.MCPType(strings.ToLower(strings.TrimSpace(req.Type))),
		Command: strings.TrimSpace(req.Command),
		Args:    req.Args,
		Env:     req.Env,
		URL:     strings.TrimSpace(req.URL),
		Headers: req.Headers,
		OAuth:   req.OAuth,
	}
	if req.Server != nil {
		filled, err := req.Server.Fill(req.Values)
		if err != nil {
			jsonError(w, http.StatusBadRequest, err.Error())
			return
		}
		cfg = filled
		cfg.OAuth = req.Server.SignIn
	}
	cfg.Disabled, cfg.Timeout, cfg.Sessionless = req.Disabled, req.Timeout, req.Sessionless
	switch cfg.Type {
	case config.MCPStdio:
		if cfg.Command == "" {
			jsonError(w, http.StatusBadRequest, "command is required for stdio MCP server")
			return
		}
		if cfg.Timeout == 0 && mcpregistry.Downloads(cfg.Command) {
			cfg.Timeout = mcpregistry.SlowStart
		}
	case config.MCPHttp, config.MCPSSE:
		if !strings.HasPrefix(cfg.URL, "http://") && !strings.HasPrefix(cfg.URL, "https://") {
			jsonError(w, http.StatusBadRequest, "valid http:// or https:// url is required for http/sse MCP server")
			return
		}
	default:
		jsonError(w, http.StatusBadRequest, "type must be stdio, http, or sse")
		return
	}

	ws, err := c.backend.GetWorkspace(id)
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	// A request that says nothing of environment or headers keeps the stored
	// ones, and one for the same address keeps the sign-in.
	if prev, ok := ws.Cfg.Config().MCP[name]; ok {
		if cfg.Env == nil {
			cfg.Env = prev.Env
		}
		if cfg.Headers == nil {
			cfg.Headers = prev.Headers
		}
		if prev.URL == cfg.URL && cfg.Type == config.MCPHttp && len(cfg.Headers) == 0 {
			cfg.OAuth = cfg.OAuth || prev.OAuth
			cfg.OAuthToken = prev.OAuthToken
			cfg.OAuthClientID, cfg.OAuthClientSecret = prev.OAuthClientID, prev.OAuthClientSecret
			cfg.OAuthCallbackPort = prev.OAuthCallbackPort
		}
	}
	// The person need not know which servers want a sign-in: the server says.
	if cfg.Type == config.MCPHttp && !cfg.OAuth && len(cfg.Headers) == 0 {
		if address, err := cfg.ResolvedURL(ws.Cfg.Resolver()); err == nil {
			cfg.OAuth = mcpregistry.NeedsSignIn(r.Context(), http.DefaultClient, address)
		}
	}
	if err := ws.Cfg.SetConfigField(config.ScopeGlobal, "mcp."+name, cfg); err != nil {
		c.handleError(w, r, err)
		return
	}
	if err := c.backend.ReloadConfig(r.Context()); err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, KremoMCPSaved{OK: true, Name: name, SignIn: cfg.OAuth && cfg.OAuthToken == nil})
}

// handleGetKremoMCPCatalog lists MCP servers to choose from.
func (c *controllerV1) handleGetKremoMCPCatalog(w http.ResponseWriter, r *http.Request) {
	query, cursor := strings.TrimSpace(r.URL.Query().Get("query")), r.URL.Query().Get("cursor")
	page := mcpregistry.Page{Servers: []mcpregistry.Server{}}
	if query != "" {
		found, err := mcpregistry.Default().Search(r.Context(), query, cursor)
		if err != nil {
			slog.Warn("Failed to search the MCP registry", "error", err)
			jsonError(w, http.StatusBadGateway, "could not reach the MCP registry")
			return
		}
		page = found
		mcpIcons().Learn(page)
	}
	jsonEncode(w, page)
}

// mcpIcons fetches and keeps the pictures of registry entries.
var mcpIcons = sync.OnceValue(func() *mcpregistry.Icons {
	return &mcpregistry.Icons{Dir: filepath.Join(config.GlobalCacheDir(), "mcp-icons")}
})

// KremoMCPIcon is the picture of a registry entry.
type KremoMCPIcon struct {
	// Data is a data address, for an image that may not load anything else.
	Data string `json:"data"`
}

// handleGetKremoMCPIcon returns the picture of an entry a search has found.
func (c *controllerV1) handleGetKremoMCPIcon(w http.ResponseWriter, r *http.Request) {
	data, err := mcpIcons().Get(r.Context(), r.URL.Query().Get("entry"))
	if err != nil {
		slog.Debug("No icon for an MCP server", "error", err)
		jsonError(w, http.StatusNotFound, mcpregistry.ErrNoIcon.Error())
		return
	}
	jsonEncode(w, KremoMCPIcon{Data: data})
}

// handleGetKremoMCPFeatured lists the MCP servers known to work.
func (c *controllerV1) handleGetKremoMCPFeatured(w http.ResponseWriter, _ *http.Request) {
	jsonEncode(w, mcpregistry.Featured(""))
}

// handleDeleteKremoMCP removes an MCP server from global config.
func (c *controllerV1) handleDeleteKremoMCP(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	name := strings.TrimSpace(r.PathValue("name"))
	if !kremoSafeName.MatchString(name) {
		jsonError(w, http.StatusBadRequest, "invalid MCP server name")
		return
	}
	ws, err := c.backend.GetWorkspace(id)
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	if err := ws.Cfg.RemoveConfigField(config.ScopeGlobal, "mcp."+name); err != nil {
		c.handleError(w, r, err)
		return
	}
	c.reloadAfterDelete(r.Context())
	jsonEncode(w, map[string]any{"ok": true, "name": name})
}

// KremoMCPTestRequest checks whether an MCP endpoint or stdio binary is reachable.
type KremoMCPTestRequest struct {
	Type    string `json:"type"`
	Command string `json:"command,omitempty"`
	URL     string `json:"url,omitempty"`
}

// KremoMCPTestResponse reports the MCP pre-flight check result.
type KremoMCPTestResponse struct {
	OK        bool   `json:"ok"`
	LatencyMs int64  `json:"latency_ms"`
	Detail    string `json:"detail,omitempty"`
	Error     string `json:"error,omitempty"`
}

// KremoMCPReconnectRequest triggers re-initialization for a named MCP server.
type KremoMCPReconnectRequest struct {
	Name string `json:"name"`
}

// mcpStatus returns the HTTP status a hosted server greets with. The older
// SSE transport opens with a plain GET.
func mcpStatus(ctx context.Context, transport config.MCPType, address string) (int, error) {
	if transport == config.MCPHttp {
		return mcpregistry.Greet(ctx, http.DefaultClient, address)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return 0, err
	}
	rsp, err := http.DefaultClient.Do(req)
	if err != nil {
		return 0, err
	}
	_ = rsp.Body.Close()
	return rsp.StatusCode, nil
}

// handlePostKremoMCPTest performs a fast local pre-flight check on stdio/http/sse MCP config.
func (c *controllerV1) handlePostKremoMCPTest(w http.ResponseWriter, r *http.Request) {
	req, ok := decodeJSON[KremoMCPTestRequest](c, w, r)
	if !ok {
		return
	}
	start := time.Now()
	mcpType := config.MCPType(strings.ToLower(strings.TrimSpace(req.Type)))
	switch mcpType {
	case config.MCPStdio:
		cmd := strings.TrimSpace(req.Command)
		if cmd == "" {
			jsonEncode(w, KremoMCPTestResponse{OK: false, Error: "command is required"})
			return
		}
		path, err := exec.LookPath(cmd)
		latency := time.Since(start).Milliseconds()
		if err != nil {
			jsonEncode(w, KremoMCPTestResponse{OK: false, LatencyMs: latency, Error: fmt.Sprintf("executable %q not found in PATH", cmd)})
			return
		}
		jsonEncode(w, KremoMCPTestResponse{OK: true, LatencyMs: latency, Detail: "found: " + path})
	case config.MCPHttp, config.MCPSSE:
		target := strings.TrimSpace(req.URL)
		if !strings.HasPrefix(target, "http://") && !strings.HasPrefix(target, "https://") {
			jsonEncode(w, KremoMCPTestResponse{OK: false, Error: "url must start with http:// or https://"})
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 8*time.Second)
		defer cancel()
		status, err := mcpStatus(ctx, mcpType, target)
		answer := KremoMCPTestResponse{LatencyMs: time.Since(start).Milliseconds()}
		switch {
		case err != nil:
			answer.Error = err.Error()
		case status == http.StatusUnauthorized || status == http.StatusForbidden:
			answer.OK, answer.Detail = true, "the server answers and asks for a sign-in or a key"
		case status < 300:
			answer.OK, answer.Detail = true, "the server answers"
		default:
			answer.Error = fmt.Sprintf("there is no MCP server at this address (HTTP %d)", status)
		}
		jsonEncode(w, answer)
	default:
		jsonEncode(w, KremoMCPTestResponse{OK: false, Error: "type must be stdio, http, or sse"})
	}
}

// handlePostKremoMCPReconnect forces reconnection of a configured MCP server.
func (c *controllerV1) handlePostKremoMCPReconnect(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	req, ok := decodeJSON[KremoMCPReconnectRequest](c, w, r)
	if !ok {
		return
	}
	name := strings.TrimSpace(req.Name)
	if !kremoSafeName.MatchString(name) {
		jsonError(w, http.StatusBadRequest, "invalid MCP server name")
		return
	}
	ws, err := c.backend.GetWorkspace(id)
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	if err := ws.MCPManager.InitializeSingleForced(r.Context(), name); err != nil {
		ws.MCPManager.Reinitialize(r.Context())
		jsonEncode(w, map[string]any{"ok": false, "name": name, "error": err.Error()})
		return
	}
	_ = ws.MCPManager.RefreshTools(r.Context(), name)
	tools, _ := ws.MCPManager.GetTools(name)
	jsonEncode(w, map[string]any{"ok": true, "name": name, "tool_count": len(tools)})
}

// handleGetKremoLogs returns the tail of the server log file.
func (c *controllerV1) handleGetKremoLogs(w http.ResponseWriter, r *http.Request) {
	maxLines := 200
	if raw := r.URL.Query().Get("lines"); raw != "" {
		if n, err := strconv.Atoi(raw); err == nil && n > 0 {
			maxLines = min(n, 1000)
		}
	}
	logPath := kremolog.LogFilePath()
	if logPath == "" {
		jsonEncode(w, KremoLogsResponse{Path: "", Lines: []string{}})
		return
	}
	f, err := os.Open(logPath)
	if err != nil {
		jsonEncode(w, KremoLogsResponse{Path: logPath, Lines: []string{}})
		return
	}
	defer f.Close()

	// Ring-buffer tail read so large log files stay fast.
	buf := make([]string, 0, maxLines)
	scanner := bufio.NewScanner(f)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for scanner.Scan() {
		line := scanner.Text()
		if len(buf) < maxLines {
			buf = append(buf, line)
		} else {
			copy(buf, buf[1:])
			buf[maxLines-1] = line
		}
	}
	jsonEncode(w, KremoLogsResponse{Path: logPath, Lines: buf})
}

// reloadSkills picks up a skill written or removed by the API. The change is
// already on disk, so a failure here is logged rather than returned.
func (c *controllerV1) reloadSkills(ctx context.Context, workspaceID string) {
	if err := c.backend.RediscoverSkills(ctx, workspaceID); err != nil {
		slog.Warn("Failed to rediscover skills", "error", err)
	}
	if err := c.backend.ReloadConfig(ctx); err != nil {
		slog.Warn("Failed to reload config after a skill change", "error", err)
	}
}

// handlePostKremoSkill creates or updates a SKILL.md file and reloads skills.
func (c *controllerV1) handlePostKremoSkill(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	req, ok := decodeJSON[KremoSkillRequest](c, w, r)
	if !ok {
		return
	}
	name := strings.ToLower(strings.TrimSpace(req.Name))
	if !kremoSafeName.MatchString(name) {
		jsonError(w, http.StatusBadRequest, "invalid skill name (use lowercase alphanumeric and hyphens)")
		return
	}
	ws, err := c.backend.GetWorkspace(id)
	if err != nil {
		c.handleError(w, r, err)
		return
	}

	baseDir := filepath.Join(ws.Cfg.WorkingDir(), ".kremo", "skills")
	if strings.EqualFold(req.Scope, "global") {
		dirs := config.GlobalSkillsDirs(nil)
		if len(dirs) > 0 {
			baseDir = dirs[0]
		}
	}
	skillDir := filepath.Join(baseDir, name)
	if err := os.MkdirAll(skillDir, 0o755); err != nil {
		c.handleError(w, r, err)
		return
	}

	content := req.Content
	if !strings.HasPrefix(strings.TrimSpace(content), "---") {
		desc := cmp.Or(strings.TrimSpace(req.Description), "Custom Kremo skill")
		content = fmt.Sprintf("---\nname: %s\ndescription: %s\n---\n\n%s\n", name, desc, strings.TrimSpace(content))
	}
	target := filepath.Join(skillDir, skills.SkillFileName)
	if err := os.WriteFile(target, []byte(content), 0o644); err != nil {
		c.handleError(w, r, err)
		return
	}
	c.reloadSkills(r.Context(), id)
	jsonEncode(w, map[string]any{"ok": true, "name": name, "path": target})
}

// handleDeleteKremoSkill removes a skill directory matching name from project or global skills dir.
func (c *controllerV1) handleDeleteKremoSkill(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	name := strings.TrimSpace(r.PathValue("name"))
	if !kremoSafeName.MatchString(name) {
		jsonError(w, http.StatusBadRequest, "invalid skill name")
		return
	}
	ws, err := c.backend.GetWorkspace(id)
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	// Only directories Kremo writes to: the other global skill folders belong
	// to other tools.
	candidates := []string{filepath.Join(ws.Cfg.WorkingDir(), ".kremo", "skills", name)}
	if dirs := config.GlobalSkillsDirs(nil); len(dirs) > 0 {
		candidates = append(candidates, filepath.Join(dirs[0], name))
	}
	removed := false
	for _, dir := range candidates {
		if info, err := os.Stat(dir); err == nil && info.IsDir() {
			if err := os.RemoveAll(dir); err != nil {
				c.handleError(w, r, err)
				return
			}
			removed = true
		}
	}
	if !removed {
		jsonError(w, http.StatusNotFound, "skill not found")
		return
	}
	c.reloadSkills(r.Context(), id)
	jsonEncode(w, map[string]any{"ok": true, "name": name})
}

// KremoCommandRequest describes a custom command to save.
type KremoCommandRequest struct {
	// ID is "user:name" or "project:name", with more colons for folders.
	ID      string `json:"id"`
	Content string `json:"content"`
}

// handlePostKremoCommand creates or updates a custom command.
func (c *controllerV1) handlePostKremoCommand(w http.ResponseWriter, r *http.Request) {
	req, ok := decodeJSON[KremoCommandRequest](c, w, r)
	if !ok {
		return
	}
	files, ok := c.commandFiles(w, r, req.ID)
	if !ok {
		return
	}
	if strings.TrimSpace(req.Content) == "" {
		jsonError(w, http.StatusBadRequest, "a command needs a text")
		return
	}
	// Written where it is, or to the first place when it is new.
	target := files[0]
	for _, file := range files {
		if _, err := os.Stat(file); err == nil {
			target = file
			break
		}
	}
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		c.handleError(w, r, err)
		return
	}
	if err := os.WriteFile(target, []byte(strings.TrimSpace(req.Content)+"\n"), 0o644); err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, map[string]any{"ok": true, "id": req.ID, "path": target})
}

// handleDeleteKremoCommand removes the file of a custom command.
func (c *controllerV1) handleDeleteKremoCommand(w http.ResponseWriter, r *http.Request) {
	files, ok := c.commandFiles(w, r, r.PathValue("command"))
	if !ok {
		return
	}
	removed := false
	for _, file := range files {
		switch err := os.Remove(file); {
		case err == nil:
			removed = true
		case !os.IsNotExist(err):
			c.handleError(w, r, err)
			return
		}
	}
	if !removed {
		jsonError(w, http.StatusNotFound, "command not found")
		return
	}
	jsonEncode(w, map[string]any{"ok": true})
}

// commandFiles finds where a command can be kept, or answers with an error.
// Each part of its name has to be a plain word, as it becomes a file name.
func (c *controllerV1) commandFiles(w http.ResponseWriter, r *http.Request, id string) ([]string, bool) {
	ws, err := c.backend.GetWorkspace(r.PathValue("id"))
	if err != nil {
		c.handleError(w, r, err)
		return nil, false
	}
	files, err := commands.File(ws.Cfg.Config(), id)
	if err != nil {
		jsonError(w, http.StatusBadRequest, err.Error())
		return nil, false
	}
	return files, true
}

// handleGetKremoAgents lists the user's own subagents.
func (c *controllerV1) handleGetKremoAgents(w http.ResponseWriter, r *http.Request) {
	ws, err := c.backend.GetWorkspace(r.PathValue("id"))
	if err != nil {
		c.handleError(w, r, err)
		return
	}
	jsonEncode(w, slices.Concat([]subagents.Agent{}, subagents.Load(ws.Cfg.Config())))
}

// handlePostKremoAgent creates or updates a subagent of the user.
func (c *controllerV1) handlePostKremoAgent(w http.ResponseWriter, r *http.Request) {
	agent, ok := decodeJSON[subagents.Agent](c, w, r)
	if !ok {
		return
	}
	ws, err := c.backend.GetWorkspace(r.PathValue("id"))
	if err == nil {
		err = subagents.Save(ws.Cfg.Config(), agent)
	}
	c.answerAgentChange(w, r, err)
}

// handleDeleteKremoAgent removes a subagent of the user.
func (c *controllerV1) handleDeleteKremoAgent(w http.ResponseWriter, r *http.Request) {
	ws, err := c.backend.GetWorkspace(r.PathValue("id"))
	if err == nil {
		err = subagents.Delete(ws.Cfg.Config(), r.PathValue("name"), r.URL.Query().Get("scope"))
	}
	c.answerAgentChange(w, r, err)
}

func (c *controllerV1) answerAgentChange(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case err == nil:
		jsonEncode(w, map[string]any{"ok": true})
	case errors.Is(err, subagents.ErrNotFound):
		jsonError(w, http.StatusNotFound, err.Error())
	case errors.Is(err, subagents.ErrInvalidName),
		errors.Is(err, subagents.ErrInvalidAccess),
		errors.Is(err, subagents.ErrNoInstructions):
		jsonError(w, http.StatusBadRequest, err.Error())
	default:
		c.handleError(w, r, err)
	}
}
