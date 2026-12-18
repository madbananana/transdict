//go:build darwin && cgo

package capture

import "testing"

func TestCopyCFDataHandlesNullSafely(t *testing.T) {
	if got := copyCFData(0); got != nil {
		t.Fatalf("copyCFData(0) = %v, want nil", got)
	}
}
