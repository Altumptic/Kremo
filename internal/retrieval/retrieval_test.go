package retrieval

import (
	"context"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"

	"github.com/Altumptic/Iskro/internal/home"
)

func project(t *testing.T, files map[string]string) string {
	t.Helper()
	root := filepath.Join(t.TempDir(), "shop")
	for name, text := range files {
		path := filepath.Join(root, filepath.FromSlash(name))
		require.NoError(t, os.MkdirAll(filepath.Dir(path), 0o755))
		require.NoError(t, os.WriteFile(path, []byte(text), 0o644))
	}
	return root
}

func paths(found []Passage) []string {
	var out []string
	for _, p := range found {
		out = append(out, p.Path)
	}
	return out
}

func TestSearchFindsTheRelevantPassage(t *testing.T) {
	t.Parallel()
	long := strings.Repeat("filler line about nothing\n", 90)
	root := project(t, map[string]string{
		"cart/discount.go": long + "// applyDiscount lowers the price of a cart.\nfunc applyDiscount(cart Cart, coupon string) int {\n\treturn 0\n}\n",
		"cart/cart.go":     "package cart\n\ntype Cart struct{}\n",
		"README.md":        "A shop.\n",
	})
	found := Search(t.Context(), root, "Why does applyDiscount ignore the coupon?", Options{Passages: 3, Bytes: 8000})
	require.NotEmpty(t, found)
	require.Equal(t, "cart/discount.go", found[0].Path)
	require.Contains(t, found[0].Text, "func applyDiscount")
	require.Equal(t, 81, found[0].Start)
	require.LessOrEqual(t, found[0].End-found[0].Start, passageLines)
}

// A question in Ukrainian still finds the code it names.
func TestSearchInUkrainian(t *testing.T) {
	t.Parallel()
	root := project(t, map[string]string{
		"auth/session.ts": "export function refreshSession(token: string) {\n  return token;\n}\n",
		"main.ts":         "console.log('hello')\n",
	})
	found := Search(t.Context(), root, "чому refreshSession не оновлює token?", Options{Passages: 3, Bytes: 8000})
	require.Equal(t, []string{"auth/session.ts"}, paths(found))
}

// Nothing private is handed to a model unasked, whatever the request says.
func TestSearchLeavesPrivateFilesAlone(t *testing.T) {
	t.Parallel()
	text := "database password connection settings\n"
	root := project(t, map[string]string{
		".env":               text,
		"prod.env":           text,
		".env.local":         text,
		"secrets.yaml":       text,
		"credentials.json":   text,
		"deploy/server.pem":  text,
		"node_modules/a.js":  text,
		"ignored/private.go": text,
		".gitignore":         "ignored/\n",
		"config/settings.go": text,
	})
	found := Search(t.Context(), root, "database password connection settings", Options{Passages: 20, Bytes: 80000})
	require.Equal(t, []string{"config/settings.go"}, paths(found))
}

func TestSearchKeepsToItsLimits(t *testing.T) {
	t.Parallel()
	files := make(map[string]string)
	for i := range 30 {
		files[fmt.Sprintf("pkg/handler%02d.go", i)] = strings.Repeat("request handler timeout\n", 200)
	}
	root := project(t, files)
	found := Search(t.Context(), root, "request handler timeout", Options{Passages: 5, Bytes: 3000})
	require.LessOrEqual(t, len(found), 5)
	require.NotEmpty(t, found)
	size, per := 0, map[string]int{}
	for _, p := range found {
		size += len(p.Text)
		per[p.Path]++
		require.LessOrEqual(t, per[p.Path], perFile)
	}
	require.LessOrEqual(t, size, 3000)

	canceled, cancel := context.WithCancel(t.Context())
	cancel()
	require.Empty(t, Search(canceled, root, "request handler timeout", Options{Passages: 5, Bytes: 3000}))
}

func TestSearchSaysNothingWithoutASubject(t *testing.T) {
	t.Parallel()
	root := project(t, map[string]string{"a.go": "package hello\n"})
	require.Empty(t, Search(t.Context(), root, "hi", Options{Passages: 5, Bytes: 3000}))
	require.Empty(t, Search(t.Context(), root, "зроби це для мене, будь ласка", Options{Passages: 5, Bytes: 3000}))
}

func TestSearchable(t *testing.T) {
	t.Parallel()
	require.False(t, Searchable(home.Dir()))
	require.False(t, Searchable(filepath.VolumeName(home.Dir())+string(filepath.Separator)))
	require.False(t, Searchable(""))
	require.True(t, Searchable(t.TempDir()))
}

func TestSplitWord(t *testing.T) {
	t.Parallel()
	require.Equal(t, []string{"parse", "HTTP", "Request"}, splitWord("parseHTTPRequest"))
	require.Equal(t, []string{"max", "file", "bytes"}, splitWord("max_file_bytes"))
	require.Equal(t, []string{"word"}, splitWord("word"))
}
