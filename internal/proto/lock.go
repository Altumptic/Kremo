package proto

// LockState is the state of the screen lock.
type LockState struct {
	// Enabled reports whether a passcode is set.
	Enabled bool `json:"enabled"`
	// Locked reports whether the server answers nothing but this until it is
	// given the passcode.
	Locked bool `json:"locked"`
	// Sealed reports that the server has just started and cannot read its
	// data before it is given the passcode, so no agent is running either.
	Sealed bool `json:"sealed"`
	// Busy reports whether an agent is working.
	Busy bool `json:"busy"`
	// Waiting reports whether an agent waits for an answer.
	Waiting bool `json:"waiting"`
}

// UnlockRequest unlocks the server with the passcode, or, from another Kremo
// process of the same user, with the key it already has.
type UnlockRequest struct {
	Passcode string `json:"passcode,omitempty"`
	Key      string `json:"key,omitempty"`
}

// PasscodeRequest sets, replaces, or, without a next one, removes the passcode.
type PasscodeRequest struct {
	Current string `json:"current,omitempty"`
	Next    string `json:"next,omitempty"`
}

// PasscodeResult tells what a new passcode did not reach yet.
type PasscodeResult struct {
	// Skipped lists the data directories another Kremo has open. They follow
	// when they are opened next.
	Skipped []string `json:"skipped"`
}
