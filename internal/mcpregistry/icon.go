package mcpregistry

import (
	"bytes"
	"cmp"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"sync"
	"syscall"
	"time"
)

const (
	iconTimeout = 8 * time.Second
	// maxIcon bounds a picture, which is shown at a few dozen pixels.
	maxIcon = 512 << 10
	// maxKnown bounds the addresses kept in memory.
	maxKnown = 5000
)

// ErrNoIcon means an entry has no picture to show.
var ErrNoIcon = errors.New("this server has no icon")

// Icons fetches the pictures of registry entries. Only addresses the registry
// gave can be asked for, by the id of the entry, and only public ones over
// HTTPS are visited, so neither an entry nor a page can reach into the local
// network through it.
type Icons struct {
	// Dir keeps what was fetched. Empty keeps nothing.
	Dir string
	// HTTP visits the addresses; nil is a client that refuses private ones.
	HTTP *http.Client

	mu    sync.Mutex
	known map[string]string
}

type icon struct {
	Src      string   `json:"src"`
	MimeType string   `json:"mimeType"`
	Sizes    []string `json:"sizes"`
}

// bestIcon prefers a drawing, which is sharp at every size, then the smallest
// picture that is large enough, which registries name by its width.
func bestIcon(icons []icon) string {
	width := func(i icon) int {
		n := 0
		for _, s := range i.Sizes {
			_, _ = fmt.Sscanf(s, "%dx", &n)
		}
		return n
	}
	score := func(i icon) int {
		switch w := width(i); {
		case i.MimeType == "image/svg+xml" || strings.HasSuffix(i.Src, ".svg"):
			return 0
		case w >= 96:
			return w
		case w == 0:
			return 1 << 20
		default:
			return 1<<21 - w
		}
	}
	icons = slices.DeleteFunc(slices.Clone(icons), func(i icon) bool {
		u, err := url.Parse(i.Src)
		return err != nil || u.Scheme != "https" || u.Host == ""
	})
	if len(icons) == 0 {
		return ""
	}
	return slices.MinFunc(icons, func(a, b icon) int { return cmp.Compare(score(a), score(b)) }).Src
}

// Learn remembers where the pictures of a page of entries are.
func (c *Icons) Learn(page Page) {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.known == nil || len(c.known) > maxKnown {
		c.known = map[string]string{}
	}
	for _, s := range page.Servers {
		address := s.icon
		if user, ok := strings.CutPrefix(s.Publisher, "github.com/"); ok && address == "" {
			address = "https://github.com/" + url.PathEscape(user) + ".png?size=96"
		}
		if address != "" {
			c.known[s.ID] = address
		}
	}
}

// Get returns the picture of an entry as a data address.
func (c *Icons) Get(ctx context.Context, id string) (string, error) {
	file := ""
	if c.Dir != "" {
		sum := sha256.Sum256([]byte(id))
		file = filepath.Join(c.Dir, hex.EncodeToString(sum[:12]))
		if data, err := os.ReadFile(file); err == nil {
			if kind := imageType(data); kind != "" {
				return dataURL(kind, data), nil
			}
		}
	}
	c.mu.Lock()
	address := c.known[id]
	c.mu.Unlock()
	if address == "" {
		return "", ErrNoIcon
	}
	data, err := c.fetch(ctx, address)
	if err != nil {
		return "", err
	}
	kind := imageType(data)
	if kind == "" {
		return "", ErrNoIcon
	}
	if file != "" {
		// A picture that cannot be kept is fetched again next time.
		if os.MkdirAll(c.Dir, 0o755) == nil {
			_ = os.WriteFile(file, data, 0o644)
		}
	}
	return dataURL(kind, data), nil
}

func (c *Icons) fetch(ctx context.Context, address string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(ctx, iconTimeout)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, address, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "image/*")
	rsp, err := cmp.Or(c.HTTP, publicOnly).Do(req)
	if err != nil {
		return nil, err
	}
	defer rsp.Body.Close()
	if rsp.StatusCode != http.StatusOK {
		return nil, ErrNoIcon
	}
	data, err := io.ReadAll(io.LimitReader(rsp.Body, maxIcon+1))
	if err != nil {
		return nil, err
	}
	if len(data) > maxIcon {
		return nil, ErrNoIcon
	}
	return data, nil
}

func dataURL(kind string, data []byte) string {
	return "data:" + kind + ";base64," + base64.StdEncoding.EncodeToString(data)
}

// imageType tells a picture by its content, whatever the server calls it. It is
// empty for anything else.
func imageType(data []byte) string {
	kind := http.DetectContentType(data)
	if strings.HasPrefix(kind, "image/") {
		return kind
	}
	head := bytes.TrimSpace(bytes.TrimPrefix(data[:min(len(data), 2048)], []byte("\xef\xbb\xbf")))
	drawn := bytes.HasPrefix(head, []byte("<svg")) ||
		(bytes.HasPrefix(head, []byte("<?xml")) || bytes.HasPrefix(head, []byte("<!--")) || bytes.HasPrefix(head, []byte("<!DOCTYPE svg"))) && bytes.Contains(head, []byte("<svg"))
	if drawn {
		return "image/svg+xml"
	}
	return ""
}

// publicOnly visits public addresses over HTTPS. The check is made on the
// address being dialed, after the name was resolved, so a name that points
// inside is refused as well.
var publicOnly = &http.Client{
	Transport: &http.Transport{
		DialContext: (&net.Dialer{
			Timeout: iconTimeout,
			Control: func(_, address string, _ syscall.RawConn) error {
				at, err := netip.ParseAddrPort(address)
				if err != nil {
					return err
				}
				if !isPublic(at.Addr()) {
					return errors.New("not a public address")
				}
				return nil
			},
		}).DialContext,
		ForceAttemptHTTP2:   true,
		TLSHandshakeTimeout: iconTimeout,
		IdleConnTimeout:     30 * time.Second,
		MaxIdleConnsPerHost: 2,
	},
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if req.URL.Scheme != "https" || len(via) > 3 {
			return errors.New("refused redirect")
		}
		return nil
	},
}

// carrierNAT is shared address space, which providers use inside.
var carrierNAT = netip.MustParsePrefix("100.64.0.0/10")

func isPublic(a netip.Addr) bool {
	a = a.Unmap()
	return a.IsGlobalUnicast() && !a.IsPrivate() && !carrierNAT.Contains(a)
}
