package event

// SetNonInteractive is a no-op; telemetry is completely disabled in Kremo.
func SetNonInteractive(bool) {}

// SetContinueBySessionID is a no-op; telemetry is completely disabled in Kremo.
func SetContinueBySessionID(bool) {}

// SetContinueLastSession is a no-op; telemetry is completely disabled in Kremo.
func SetContinueLastSession(bool) {}

// Init is a no-op; telemetry is completely disabled in Kremo.
func Init() {}

// GetID returns an empty string; Kremo collects no machine or user identifiers.
func GetID() string { return "" }

// send is a no-op; telemetry is completely disabled in Kremo.
func send(string, ...any) {}

// Error is a no-op; telemetry is completely disabled in Kremo.
func Error(any, ...any) {}

// Flush is a no-op; telemetry is completely disabled in Kremo.
func Flush() {}
