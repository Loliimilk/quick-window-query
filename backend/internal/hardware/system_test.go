package hardware

import (
	"context"
	"testing"
)

func TestCancelledInspectionDoesNotReportHardware(t *testing.T) {
	ctx, cancel := context.WithCancel(t.Context())
	cancel()
	if _, err := Inspect(ctx); err == nil {
		t.Fatal("cancelled scan reported success")
	}
}

func TestRoundGiB(t *testing.T) {
	if got := roundGiB(16074.0 / 1024); got != 15.7 {
		t.Fatalf("expected 15.7 GiB, got %g", got)
	}
}
