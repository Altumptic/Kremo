package server

import (
	"fmt"
	"net/http"
	"path/filepath"
	"testing"
	"time"

	"github.com/Altumptic/Kremo/internal/projects"
	"github.com/stretchr/testify/require"
)

// TestProjects checks the projects Kremo was used in are listed as `kremo
// projects` lists them: the latest first, open or not, and even when the
// folder is gone.
func TestProjects(t *testing.T) {
	t.Setenv("KREMO_GLOBAL_DATA", t.TempDir())
	c := newTestController()
	c.server.installHandler()
	list := func() string {
		rec := request(t, c, http.MethodGet, "/v1/projects", "")
		require.Equal(t, http.StatusOK, rec.Code, rec.Body.String())
		return rec.Body.String()
	}
	require.JSONEq(t, `[]`, list())

	here, gone := t.TempDir(), filepath.Join(t.TempDir(), "gone")
	require.NoError(t, projects.Register(here, "here.kremo"))
	require.NoError(t, projects.Register(gone, "gone.kremo"))
	stored, err := projects.List()
	require.NoError(t, err)
	project := func(path, dataDir string, used time.Time) string {
		return fmt.Sprintf(`{"path": %q, "data_dir": %q, "last_accessed": %q}`, path, dataDir, used.Format(time.RFC3339Nano))
	}
	require.JSONEq(t, "["+project(gone, "gone.kremo", stored[0].LastAccessed)+","+project(here, "here.kremo", stored[1].LastAccessed)+"]", list())
}
