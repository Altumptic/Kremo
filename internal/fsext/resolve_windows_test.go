//go:build windows

package fsext

import (
	"os"
	"path/filepath"
	"testing"

	"github.com/stretchr/testify/require"
)

// A driveless rooted path is on the current drive, as Windows opens it, not
// below the working directory.
func TestResolvePathDrivelessRooted(t *testing.T) {
	t.Parallel()

	wd, err := os.Getwd()
	require.NoError(t, err)
	got, err := ResolvePath(`\iskro-test-missing\x`)
	require.NoError(t, err)
	require.Equal(t, filepath.VolumeName(wd)+`\iskro-test-missing\x`, got)

	_, err = ResolvePath(`C:iskro-test-missing`)
	require.Error(t, err)
}
