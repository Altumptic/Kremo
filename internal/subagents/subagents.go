// Package subagents keeps the user's own subagents: Markdown files with
// instructions, which the main agent hands tasks to by name.
package subagents

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"strings"

	"gopkg.in/yaml.v3"

	"github.com/Altumptic/Iskro/internal/config"
	"github.com/Altumptic/Iskro/internal/home"
)

// Access levels of a subagent, as the agent tool takes them.
const (
	AccessRead  = "read"
	AccessWrite = "write"
)

// Scopes say where an agent is kept.
const (
	ScopeProject = "project"
	ScopeGlobal  = "global"
)

var (
	// ErrInvalidName means a name can't be a file name and a word to call.
	ErrInvalidName = errors.New("invalid agent name (use letters, numbers, _ and -)")
	// ErrNoInstructions means the agent would not differ from the usual one.
	ErrNoInstructions = errors.New("an agent needs instructions")
	// ErrInvalidAccess means access is neither read nor write.
	ErrInvalidAccess = errors.New(`access must be "read" or "write"`)
	// ErrNotFound means there is no such agent.
	ErrNotFound = errors.New("agent not found")
)

var validName = regexp.MustCompile(`^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$`)

// Agent is a subagent of the user.
type Agent struct {
	// Name is the name of its file without the extension.
	Name string `json:"name" yaml:"-"`
	// Description tells the main agent when to call it.
	Description string `json:"description,omitempty" yaml:"description,omitempty"`
	// Access is read, unless it may change files.
	Access string `json:"access,omitempty" yaml:"access,omitempty"`
	// Model is "provider/model", or empty for the model of the chat.
	Model        string `json:"model,omitempty" yaml:"model,omitempty"`
	Instructions string `json:"instructions" yaml:"-"`
	Scope        string `json:"scope,omitempty" yaml:"-"`
}

// Dir returns the folder that holds the agents of a scope.
func Dir(cfg *config.Config, scope string) string {
	if scope == ScopeGlobal {
		return filepath.Join(home.Config(), "iskro", "agents")
	}
	return filepath.Join(cfg.Options.DataDirectory, "agents")
}

// Load returns the agents, sorted by name. One of the project takes the place
// of one with the same name kept for everywhere. Files it can't read are left
// out.
func Load(cfg *config.Config) []Agent {
	if config.IsClean() {
		return nil
	}
	byName := map[string]Agent{}
	for _, scope := range []string{ScopeGlobal, ScopeProject} {
		files, _ := filepath.Glob(filepath.Join(escapeGlob(Dir(cfg, scope)), "*.md"))
		for _, file := range files {
			content, err := os.ReadFile(file)
			if err != nil {
				continue
			}
			agent, err := Parse(strings.TrimSuffix(filepath.Base(file), ".md"), string(content))
			if err != nil {
				continue
			}
			agent.Scope = scope
			byName[agent.Name] = agent
		}
	}
	agents := make([]Agent, 0, len(byName))
	for _, agent := range byName {
		agents = append(agents, agent)
	}
	slices.SortFunc(agents, func(a, b Agent) int { return strings.Compare(a.Name, b.Name) })
	return agents
}

// Find returns the agent with a name.
func Find(cfg *config.Config, name string) (Agent, error) {
	agents := Load(cfg)
	i := slices.IndexFunc(agents, func(a Agent) bool { return a.Name == name })
	if i < 0 {
		return Agent{}, fmt.Errorf("%w: %s", ErrNotFound, name)
	}
	return agents[i], nil
}

// Parse reads an agent file. Its settings at the top are optional.
func Parse(name, content string) (Agent, error) {
	content = strings.TrimPrefix(content, "\uFEFF")
	content = strings.TrimSpace(strings.ReplaceAll(content, "\r\n", "\n"))
	var agent Agent
	if rest, ok := strings.CutPrefix(content, "---\n"); ok {
		settings, body, closed := strings.Cut("\n"+rest, "\n---")
		if !closed {
			return Agent{}, errors.New("unclosed frontmatter")
		}
		if err := yaml.Unmarshal([]byte(settings), &agent); err != nil {
			return Agent{}, fmt.Errorf("parsing frontmatter: %w", err)
		}
		content = strings.TrimSpace(body)
	}
	agent.Name, agent.Instructions = name, content
	return agent, agent.check()
}

// check fills in the defaults and reports what is wrong.
func (a *Agent) check() error {
	a.Description = strings.TrimSpace(a.Description)
	a.Model = strings.TrimSpace(a.Model)
	a.Instructions = strings.TrimSpace(a.Instructions)
	if a.Access == "" {
		a.Access = AccessRead
	}
	switch {
	case !validName.MatchString(a.Name):
		return ErrInvalidName
	case a.Instructions == "":
		return ErrNoInstructions
	case a.Access != AccessRead && a.Access != AccessWrite:
		return ErrInvalidAccess
	}
	return nil
}

// Save writes an agent to the folder of its scope.
func Save(cfg *config.Config, agent Agent) error {
	if err := agent.check(); err != nil {
		return err
	}
	settings, err := yaml.Marshal(agent)
	if err != nil {
		return err
	}
	dir := Dir(cfg, agent.Scope)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	content := fmt.Sprintf("---\n%s---\n\n%s\n", settings, agent.Instructions)
	return os.WriteFile(filepath.Join(dir, agent.Name+".md"), []byte(content), 0o644)
}

// Delete removes the file of an agent.
func Delete(cfg *config.Config, name, scope string) error {
	if !validName.MatchString(name) {
		return ErrInvalidName
	}
	err := os.Remove(filepath.Join(Dir(cfg, scope), name+".md"))
	if errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("%w: %s", ErrNotFound, name)
	}
	return err
}

// ModelParts splits Model into the provider and the model.
func (a Agent) ModelParts() (provider, model string) {
	provider, model, ok := strings.Cut(a.Model, "/")
	if !ok {
		return "", a.Model
	}
	return provider, model
}

// Brief is the task as the subagent gets it. The instructions go with it
// rather than into the system prompt, so that they stay in the subagent's
// transcript and a resumed one still has them.
func (a Agent) Brief(task string) string {
	return "<instructions>\n" + a.Instructions + "\n</instructions>\n\n<task>\n" + task + "\n</task>"
}

// Catalog tells the main agent which agents there are, or is empty.
func Catalog(agents []Agent) string {
	if len(agents) == 0 {
		return ""
	}
	var b strings.Builder
	b.WriteString("\n\nThe user's own agents. Pass the name as `agent` when a task fits its description, or when the user names it, such as with a message that starts with `agent:` and the name. It brings its own instructions, access and model:\n")
	for _, a := range agents {
		description := strings.Join(strings.Fields(a.Description), " ")
		if description == "" {
			description = "no description"
		}
		fmt.Fprintf(&b, "- `%s` (%s): %s\n", a.Name, a.Access, description)
	}
	return strings.TrimRight(b.String(), "\n")
}

// escapeGlob makes a folder's name match only itself in a pattern.
func escapeGlob(path string) string {
	return strings.NewReplacer("[", "[[]", "*", "[*]", "?", "[?]").Replace(path)
}
