//go:build !darwin

package notification

import (
	_ "embed"
)

//go:embed iskro-icon-solo.png
var Icon []byte
