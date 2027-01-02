// Package mcpregistry finds MCP servers to connect: a short list of proven
// ones, and everything the official registry at
// registry.modelcontextprotocol.io lists.
package mcpregistry

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"maps"
	"net/http"
	"net/url"
	"regexp"
	"runtime"
	"slices"
	"strings"
	"time"

	"github.com/Altumptic/Iskro/internal/config"
)

const (
	// DefaultURL is the official registry.
	DefaultURL = "https://registry.modelcontextprotocol.io"

	requestTimeout = 15 * time.Second
	// pageSize is the most entries the registry returns at once.
	pageSize = 100
	// maxAnswer bounds what is read of one answer.
	maxAnswer = 8 << 20
)

// Input is a value the user fills in before a server can be connected.
type Input struct {
	Key         string   `json:"key"`
	Label       string   `json:"label"`
	Description string   `json:"description,omitempty"`
	Default     string   `json:"default,omitempty"`
	Choices     []string `json:"choices,omitempty"`
	Secret      bool     `json:"secret,omitempty"`
	Required    bool     `json:"required,omitempty"`
}

// Server is an MCP server that can be connected. Args, URL, Env and Headers
// refer to an input as {key}.
type Server struct {
	// Name is what the server is called in the configuration.
	Name string `json:"name"`
	// ID names the entry in the registry. The proven ones have none.
	ID          string `json:"id,omitempty"`
	Title       string `json:"title"`
	Description string `json:"description,omitempty"`
	// Publisher is the domain or GitHub account that proved to the registry
	// that the entry is its own.
	Publisher string            `json:"publisher,omitempty"`
	Website   string            `json:"website,omitempty"`
	Featured  bool              `json:"featured,omitempty"`
	Type      string            `json:"type"`
	Command   string            `json:"command,omitempty"`
	Args      []string          `json:"args,omitempty"`
	URL       string            `json:"url,omitempty"`
	Env       map[string]string `json:"env,omitempty"`
	Headers   map[string]string `json:"headers,omitempty"`
	Inputs    []Input           `json:"inputs,omitempty"`
	// SignIn marks a server the user signs in to in a browser.
	SignIn bool `json:"sign_in,omitempty"`
	// HasIcon tells that the entry names a picture of its own, see [Icons].
	HasIcon bool `json:"has_icon,omitempty"`
	icon    string
}

// Page is one answer to a search.
type Page struct {
	Servers []Server `json:"servers"`
	// Next continues the search. It is empty at the end.
	Next string `json:"next,omitempty"`
}

// Client searches a registry.
type Client struct {
	URL  string
	HTTP *http.Client
}

// Default searches the official registry.
func Default() *Client { return &Client{URL: DefaultURL, HTTP: http.DefaultClient} }

// Search returns the servers whose name contains query, the best match first.
func (c *Client) Search(ctx context.Context, query, cursor string) (Page, error) {
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()
	q := url.Values{"limit": {fmt.Sprint(pageSize)}, "version": {"latest"}}
	if query = strings.TrimSpace(query); query != "" {
		// Names in the registry have no spaces.
		q.Set("search", strings.Join(strings.Fields(query), "-"))
	}
	if cursor != "" {
		q.Set("cursor", cursor)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.URL+"/v0.1/servers?"+q.Encode(), nil)
	if err != nil {
		return Page{}, err
	}
	req.Header.Set("Accept", "application/json")
	rsp, err := c.HTTP.Do(req)
	if err != nil && ctx.Err() == nil {
		// A connection that failed once usually succeeds at once after.
		rsp, err = c.HTTP.Do(req)
	}
	if err != nil {
		if failed := (*url.Error)(nil); errors.As(err, &failed) {
			// The whole address says nothing to the user.
			err = failed.Err
		}
		return Page{}, fmt.Errorf("could not reach the MCP registry: %w", err)
	}
	defer rsp.Body.Close()
	if rsp.StatusCode != http.StatusOK {
		return Page{}, fmt.Errorf("the MCP registry answered %d", rsp.StatusCode)
	}
	var answer struct {
		Servers []struct {
			Server entry `json:"server"`
			Meta   map[string]struct {
				Status string `json:"status"`
			} `json:"_meta"`
		} `json:"servers"`
		Metadata struct {
			NextCursor string `json:"nextCursor"`
		} `json:"metadata"`
	}
	if err := json.NewDecoder(io.LimitReader(rsp.Body, maxAnswer)).Decode(&answer); err != nil {
		return Page{}, fmt.Errorf("could not read the answer of the MCP registry: %w", err)
	}
	page := Page{Servers: []Server{}, Next: answer.Metadata.NextCursor}
	for _, item := range answer.Servers {
		status := item.Meta["io.modelcontextprotocol.registry/official"].Status
		if status != "" && status != "active" {
			continue
		}
		if s, ok := item.Server.server(); ok {
			page.Servers = append(page.Servers, s)
		}
	}
	slices.SortStableFunc(page.Servers, func(a, b Server) int {
		return cmp.Compare(rank(a, query), rank(b, query))
	})
	return page, nil
}

// rank puts a server of the asked name before those that only mention it, and
// one its maker published under its own domain before others.
func rank(s Server, query string) int {
	query = strings.ToLower(query)
	title := strings.ToLower(s.Title)
	owner, _, _ := strings.Cut(s.Publisher, ".")
	switch {
	case query == "":
		return 0
	case owner == query:
		return 0
	case title == query || s.Name == query:
		return 1
	case strings.HasPrefix(title, query):
		return 2
	case strings.Contains(title, query):
		return 3
	default:
		return 4
	}
}

// The format of the registry, as far as it is used.
type (
	variable struct {
		Description string   `json:"description"`
		IsRequired  bool     `json:"isRequired"`
		IsSecret    bool     `json:"isSecret"`
		Default     string   `json:"default"`
		Choices     []string `json:"choices"`
	}
	keyed struct {
		variable
		Name      string              `json:"name"`
		Value     string              `json:"value"`
		Variables map[string]variable `json:"variables"`
	}
	argument struct {
		keyed
		Type      string `json:"type"`
		ValueHint string `json:"valueHint"`
	}
	transport struct {
		Type      string              `json:"type"`
		URL       string              `json:"url"`
		Headers   []keyed             `json:"headers"`
		Variables map[string]variable `json:"variables"`
	}
	pkg struct {
		RegistryType string     `json:"registryType"`
		Identifier   string     `json:"identifier"`
		Version      string     `json:"version"`
		Transport    transport  `json:"transport"`
		Arguments    []argument `json:"packageArguments"`
		Runtime      []argument `json:"runtimeArguments"`
		Env          []keyed    `json:"environmentVariables"`
	}
	entry struct {
		Name        string `json:"name"`
		Title       string `json:"title"`
		Description string `json:"description"`
		WebsiteURL  string `json:"websiteUrl"`
		Repository  struct {
			URL string `json:"url"`
		} `json:"repository"`
		Icons    []icon      `json:"icons"`
		Remotes  []transport `json:"remotes"`
		Packages []pkg       `json:"packages"`
	}
)

var (
	placeholder = regexp.MustCompile(`\{([A-Za-z0-9_.-]+)\}`)
	// A package name is given to a program as an argument, so one that
	// starts like an option is refused.
	packageName = regexp.MustCompile(`^@?[A-Za-z0-9][A-Za-z0-9_.:/@-]*$`)
	version     = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9_.+-]*$`)
	envName     = regexp.MustCompile(`^[A-Za-z_][A-Za-z0-9_]*$`)
	notInName   = regexp.MustCompile(`[^a-z0-9_-]+`)
)

// server turns an entry into something that can be connected. It reports
// false when Iskro has no way to run it.
func (e entry) server() (Server, bool) {
	s := Server{
		ID: e.Name, Name: configName(e.Name), Title: strings.TrimSpace(e.Title),
		Description: strings.TrimSpace(e.Description), Publisher: publisher(e.Name),
		Website: webPage(e.WebsiteURL, e.Repository.URL), icon: bestIcon(e.Icons),
	}
	s.HasIcon = s.icon != ""
	if s.Title == "" {
		_, last, _ := strings.Cut(e.Name, "/")
		s.Title = cmp.Or(last, e.Name)
	}
	// A hosted server needs nothing installed.
	for _, kind := range []string{"streamable-http", "sse"} {
		for _, t := range e.Remotes {
			if t.Type == kind && s.remote(t) {
				return s, true
			}
		}
	}
	for _, kind := range []string{"npm", "pypi", "oci"} {
		for _, p := range e.Packages {
			if p.RegistryType == kind && s.install(p) {
				return s, true
			}
		}
	}
	return Server{}, false
}

func (s *Server) remote(t transport) bool {
	if !strings.HasPrefix(t.URL, "https://") {
		return false
	}
	s.Type, s.URL = string(config.MCPHttp), t.URL
	if t.Type == "sse" {
		s.Type = string(config.MCPSSE)
	}
	s.Inputs, s.Headers = nil, map[string]string{}
	for _, m := range placeholder.FindAllStringSubmatch(t.URL, -1) {
		v := t.Variables[m[1]]
		v.IsRequired = true
		s.ask(m[1], m[1], v)
	}
	for _, h := range t.Headers {
		if h.Name == "" {
			continue
		}
		s.Headers[h.Name] = s.value(h)
	}
	return true
}

func (s *Server) install(p pkg) bool {
	if p.Transport.Type != "" && p.Transport.Type != "stdio" {
		return false
	}
	if !packageName.MatchString(p.Identifier) || (p.Version != "" && !version.MatchString(p.Version)) {
		return false
	}
	// Options of the program that runs the package decide what it may touch,
	// a folder of the computer say, so a server that needs some is left to
	// the user to set up.
	if slices.ContainsFunc(p.Runtime, func(a argument) bool { return a.IsRequired && p.RegistryType == "oci" }) {
		return false
	}
	s.Type, s.Inputs, s.Env = string(config.MCPStdio), nil, map[string]string{}
	at := func(sep string) string {
		if p.Version == "" || p.Version == "latest" {
			return p.Identifier
		}
		return p.Identifier + sep + p.Version
	}
	for _, v := range p.Env {
		if envName.MatchString(v.Name) {
			s.Env[v.Name] = s.value(v)
		}
	}
	switch p.RegistryType {
	case "npm":
		s.Command, s.Args = "npx", []string{"-y", at("@")}
	case "pypi":
		s.Command, s.Args = "uvx", []string{at("@")}
	case "oci":
		s.Command, s.Args = "docker", []string{"run", "-i", "--rm"}
		for _, name := range slices.Sorted(maps.Keys(s.Env)) {
			s.Args = append(s.Args, "-e", name)
		}
		image := p.Identifier
		if tagged := strings.Contains(image[strings.LastIndex(image, "/")+1:], ":"); !tagged && !strings.Contains(image, "@") {
			image = at(":")
		}
		s.Args = append(s.Args, image)
	}
	for _, a := range p.Arguments {
		// What may be left out is, unless the entry gives its value.
		if !a.IsRequired && a.Value == "" && a.Default == "" {
			continue
		}
		if a.Type == "named" {
			if a.Name == "" {
				continue
			}
			s.Args = append(s.Args, a.Name)
			a.keyed.Name = strings.TrimLeft(a.Name, "-")
		} else {
			a.keyed.Name = cmp.Or(a.ValueHint, a.Name, fmt.Sprintf("argument-%d", len(s.Args)))
		}
		a.IsRequired = true
		s.Args = append(s.Args, s.value(a.keyed))
	}
	return true
}

// value returns the template of a named value and asks for what it needs.
func (s *Server) value(k keyed) string {
	if k.Value == "" {
		key := notKey.ReplaceAllString(k.Name, "_")
		s.ask(key, k.Name, k.variable)
		return "{" + key + "}"
	}
	for _, m := range placeholder.FindAllStringSubmatch(k.Value, -1) {
		v, ok := k.Variables[m[1]]
		if !ok {
			v = variable{Description: k.Description, IsSecret: k.IsSecret}
		}
		v.IsRequired = v.IsRequired || k.IsRequired
		s.ask(m[1], m[1], v)
	}
	return k.Value
}

var notKey = regexp.MustCompile(`[^A-Za-z0-9_.-]+`)

func (s *Server) ask(key, label string, v variable) {
	if slices.ContainsFunc(s.Inputs, func(i Input) bool { return i.Key == key }) {
		return
	}
	s.Inputs = append(s.Inputs, Input{
		Key: key, Label: label, Description: v.Description, Default: v.Default,
		Choices: v.Choices, Secret: v.IsSecret, Required: v.IsRequired,
	})
}

// Fill puts the values the user gave in place of the inputs and returns the
// server's configuration. An optional header or variable nobody filled in is
// left out. Nothing in the result is expanded by the shell: neither what the
// registry says nor a key that happens to contain a $ is a script.
func (s Server) Fill(values map[string]string) (config.MCPConfig, error) {
	given := map[string]string{}
	for _, in := range s.Inputs {
		v := cmp.Or(strings.TrimSpace(values[in.Key]), in.Default)
		if v == "" && in.Required {
			return config.MCPConfig{}, fmt.Errorf("fill in %s", in.Label)
		}
		if v != "" && len(in.Choices) > 0 && !slices.Contains(in.Choices, v) {
			return config.MCPConfig{}, fmt.Errorf("%s must be one of: %s", in.Label, strings.Join(in.Choices, ", "))
		}
		given[in.Key] = v
	}
	put := func(template string) (string, bool) {
		whole := true
		out := placeholder.ReplaceAllStringFunc(template, func(m string) string {
			v, asked := given[m[1:len(m)-1]]
			if !asked {
				return m
			}
			whole = whole && v != ""
			return v
		})
		return config.EscapeValue(out), whole
	}
	putAll := func(m map[string]string) map[string]string {
		out := map[string]string{}
		for k, t := range m {
			if v, ok := put(t); ok {
				out[k] = v
			}
		}
		return out
	}
	cfg := config.MCPConfig{Type: config.MCPType(s.Type), Command: s.Command, Env: putAll(s.Env), Headers: putAll(s.Headers)}
	cfg.URL, _ = put(s.URL)
	for _, a := range s.Args {
		if v, ok := put(a); ok {
			cfg.Args = append(cfg.Args, v)
		}
	}
	return cfg, nil
}

// SlowStart is how long a server that is downloaded on its first start may
// take, in seconds.
const SlowStart = 120

// Downloads reports whether a command fetches the server it runs.
func Downloads(command string) bool {
	name := strings.ToLower(command[strings.LastIndexAny(command, `/\`)+1:])
	if runtime.GOOS == "windows" {
		name = strings.TrimSuffix(strings.TrimSuffix(name, ".exe"), ".cmd")
	}
	return slices.Contains([]string{"npx", "bunx", "pnpx", "uvx", "uv", "pipx", "docker", "podman"}, name)
}

// NeedsSignIn asks a hosted server whether it lets strangers in. One that
// does not answer, or refuses for another reason, is reported as open: the
// attempt to connect says what is wrong with it.
func NeedsSignIn(ctx context.Context, client *http.Client, address string) bool {
	status, err := Greet(ctx, client, address)
	return err == nil && status == http.StatusUnauthorized
}

// Greet says hello to a hosted server and returns the HTTP status it answers
// with.
func Greet(ctx context.Context, client *http.Client, address string) (int, error) {
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()
	const hello = `{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","capabilities":{},"clientInfo":{"name":"iskro","version":"1"}}}`
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, address, strings.NewReader(hello))
	if err != nil {
		return 0, err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("Accept", "application/json, text/event-stream")
	rsp, err := client.Do(req)
	if err != nil {
		return 0, err
	}
	_ = rsp.Body.Close()
	return rsp.StatusCode, nil
}

// configName makes a short name of a registry one: com.notion/mcp is notion,
// io.github.someone/weather-mcp is weather.
func configName(id string) string {
	domain, last, _ := strings.Cut(strings.ToLower(id), "/")
	name := last
	for _, extra := range []string{"mcp-server-", "server-", "mcp-"} {
		name = strings.TrimPrefix(name, extra)
	}
	for _, extra := range []string{"-mcp-server", "-server", "-mcp"} {
		name = strings.TrimSuffix(name, extra)
	}
	if name == "" || name == "mcp" || name == "server" {
		parts := strings.Split(domain, ".")
		name = parts[len(parts)-1]
		if name == "mcp" && len(parts) > 1 {
			name = parts[len(parts)-2]
		}
	}
	name = strings.Trim(notInName.ReplaceAllString(name, "-"), "-_")
	return cmp.Or(name[:min(len(name), 60)], "server")
}

// publisher turns the reversed domain an entry is named after around.
func publisher(id string) string {
	domain, _, _ := strings.Cut(id, "/")
	if user, ok := strings.CutPrefix(domain, "io.github."); ok {
		return "github.com/" + user
	}
	parts := strings.Split(domain, ".")
	slices.Reverse(parts)
	return strings.Join(parts, ".")
}

func webPage(addresses ...string) string {
	for _, a := range addresses {
		if strings.HasPrefix(a, "https://") {
			return a
		}
	}
	return ""
}
