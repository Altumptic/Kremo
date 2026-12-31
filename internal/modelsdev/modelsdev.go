// Package modelsdev lists the hosted providers of models.dev, the open
// catalog OpenCode uses too, beyond those that come from Catwalk. It is a
// snapshot: `go generate ./internal/modelsdev` fetches a new one.
package modelsdev

import (
	"bytes"
	"compress/gzip"
	_ "embed"
	"encoding/json"
	"fmt"
	"regexp"
	"strings"
	"sync"

	"charm.land/catwalk/v3/pkg/catwalk"
)

//go:generate go run ./gen

// The data comes from https://github.com/sst/models.dev, MIT License,
// Copyright (c) 2025 models.dev.
//
//go:embed providers.json.gz
var snapshot []byte

// Provider is a hosted provider and its models that can use tools.
type Provider struct {
	ID   string       `json:"id"`
	Name string       `json:"name"`
	Type catwalk.Type `json:"type"`
	// BaseURL may hold names in ${}, such as an account, for the user to
	// fill in.
	BaseURL string `json:"base_url"`
	// Env is the environment variable that holds the API key by custom.
	Env    string          `json:"env,omitempty"`
	Doc    string          `json:"doc,omitempty"`
	Models []catwalk.Model `json:"models"`
}

var load = sync.OnceValues(func() ([]Provider, map[string]int) {
	var list []Provider
	r, err := gzip.NewReader(bytes.NewReader(snapshot))
	if err == nil {
		err = json.NewDecoder(r).Decode(&list)
	}
	if err != nil {
		panic(fmt.Sprintf("modelsdev: broken snapshot: %v", err))
	}
	index := make(map[string]int, len(list))
	for i, p := range list {
		index[p.ID] = i
	}
	return list, index
})

// Providers returns every provider, by name. Callers must not change it.
func Providers() []Provider {
	list, _ := load()
	return list
}

// Get returns the provider with an ID.
func Get(id string) (Provider, bool) {
	list, index := load()
	i, ok := index[id]
	if !ok {
		return Provider{}, false
	}
	return list[i], true
}

var variable = regexp.MustCompile(`\$\{(\w+)\}`)

// Variables names what the user has to fill in in the base URL.
func (p Provider) Variables() []string {
	var names []string
	for _, m := range variable.FindAllStringSubmatch(p.BaseURL, -1) {
		names = append(names, m[1])
	}
	return names
}

// Serves reports whether baseURL is the provider's own address, with
// whatever the user filled in.
func (p Provider) Serves(baseURL string) bool {
	parts := variable.Split(p.BaseURL, -1)
	for i := range parts {
		parts[i] = regexp.QuoteMeta(parts[i])
	}
	pattern := "^" + strings.TrimSuffix(strings.Join(parts, `[^/]+`), "/") + "/?$"
	ok, err := regexp.MatchString(pattern, baseURL)
	return err == nil && ok
}

// Endpoint reduces a base URL to what tells services apart, for finding
// that two entries are the same one.
func Endpoint(baseURL string) string {
	_, rest, found := strings.Cut(baseURL, "://")
	if !found {
		return ""
	}
	return strings.TrimSuffix(strings.TrimSuffix(strings.ToLower(rest), "/"), "/v1")
}
