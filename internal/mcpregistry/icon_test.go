package mcpregistry

import (
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"testing"

	"github.com/stretchr/testify/require"
)

const drawing = `<svg xmlns="http://www.w3.org/2000/svg"><path d="M0 0h9v9z"/></svg>`

func TestBestIcon(t *testing.T) {
	t.Parallel()

	small, large, huge := icon{Src: "https://x.io/48.png", Sizes: []string{"48x48"}}, icon{Src: "https://x.io/128.png", Sizes: []string{"128x128"}}, icon{Src: "https://x.io/1024.png", Sizes: []string{"1024x1024"}}
	require.Equal(t, large.Src, bestIcon([]icon{small, huge, large}))
	require.Equal(t, "https://x.io/a.svg", bestIcon([]icon{large, {Src: "https://x.io/a.svg"}}))
	require.Empty(t, bestIcon([]icon{{Src: "http://x.io/a.svg"}, {Src: "file:///etc/passwd"}, {Src: "https:///a.png"}}))
	require.Empty(t, bestIcon(nil))
}

func TestIcons(t *testing.T) {
	t.Parallel()

	var asked int
	srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		asked++
		switch r.URL.Path {
		case "/a.svg":
			_, _ = w.Write([]byte(drawing))
		case "/page":
			_, _ = w.Write([]byte("<html><svg></svg></html>"))
		case "/big.svg":
			_, _ = w.Write([]byte(drawing + strings.Repeat(" ", maxIcon)))
		default:
			http.NotFound(w, r)
		}
	}))
	t.Cleanup(srv.Close)

	icons := &Icons{Dir: t.TempDir(), HTTP: srv.Client()}
	icons.Learn(Page{Servers: []Server{
		{ID: "a", icon: srv.URL + "/a.svg"},
		{ID: "page", icon: srv.URL + "/page"},
		{ID: "big", icon: srv.URL + "/big.svg"},
		{ID: "gone", icon: srv.URL + "/gone"},
		{ID: "none"},
	}})
	got, err := icons.Get(t.Context(), "a")
	require.NoError(t, err)
	require.True(t, strings.HasPrefix(got, "data:image/svg+xml;base64,"))
	for _, id := range []string{"page", "big", "gone", "none", "never seen", srv.URL + "/a.svg"} {
		_, err := icons.Get(t.Context(), id)
		require.ErrorIs(t, err, ErrNoIcon, id)
	}

	// What was fetched once is there after a restart.
	before := asked
	again, err := (&Icons{Dir: icons.Dir}).Get(t.Context(), "a")
	require.NoError(t, err)
	require.Equal(t, got, again)
	require.Equal(t, before, asked)
}

// TestIconsStayOutside makes sure an entry cannot make Iskro visit a service
// of the local network.
func TestIconsStayOutside(t *testing.T) {
	t.Parallel()

	srv := httptest.NewTLSServer(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { t.Error("visited") }))
	t.Cleanup(srv.Close)
	icons := &Icons{}
	icons.Learn(Page{Servers: []Server{{ID: "a", icon: srv.URL + "/a.svg"}}})
	_, err := icons.Get(t.Context(), "a")
	require.ErrorContains(t, err, "not a public address")

	for _, a := range []string{"127.0.0.1", "10.1.2.3", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fe80::1", "fd00::1", "::ffff:10.0.0.1", "0.0.0.0", "224.0.0.1"} {
		require.False(t, isPublic(netip.MustParseAddr(a)), a)
	}
	require.True(t, isPublic(netip.MustParseAddr("140.82.121.4")))
}
