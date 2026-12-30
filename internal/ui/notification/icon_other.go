//go:build !darwin

package notification

import (
	_ "embed"
)

//go:embed kremo-icon-solo.png
var Icon []byte
