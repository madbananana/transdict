package gui

import (
	"testing"

	"transdict/internal/capture"
)

// The crop kept for 遮挡后重识别 outlives the session it came from as soon as the
// user starts another capture. Pixelating a crop nobody asked for would then
// overwrite the new selection's image, so the stale request has to be refused.
func TestMaskWithoutACropIsRefused(t *testing.T) {
	err := (&Service{}).MaskAndRecognize([]capture.MaskRect{{X: 0, Y: 0, W: 4, H: 4}})
	if err == nil {
		t.Fatal("没有选区截图时应拒绝重识别")
	}
	if err.Error() != "截图已过期，请重新截取" {
		t.Errorf("得到 %q", err.Error())
	}
}

func TestCancelResetsBothSilentAndOCROnlyFlags(t *testing.T) {
	s := &Service{}
	s.capture.mu.Lock()
	s.capture.session = "sess-1"
	s.capture.silent = true
	s.capture.ocrOnly = true
	s.capture.overlays = []captureOverlay{{frame: 0, win: nil}}
	s.capture.mu.Unlock()

	s.Cancel()

	s.capture.mu.Lock()
	defer s.capture.mu.Unlock()
	if s.capture.silent {
		t.Error("Cancel did not reset silent flag")
	}
	if s.capture.ocrOnly {
		t.Error("Cancel did not reset ocrOnly flag")
	}
	if s.capture.session != "" {
		t.Errorf("Cancel did not clear session: %q", s.capture.session)
	}
	if len(s.capture.overlays) != 0 {
		t.Errorf("Cancel did not clear overlays: %d", len(s.capture.overlays))
	}
}

func TestStartCaptureResetsModeFlagsOnFailure(t *testing.T) {
	s := &Service{cfg: testStore(t)}

	if err := s.StartSilent(); err == nil {
		t.Fatal("StartSilent without wails should fail")
	}
	s.capture.mu.Lock()
	silentAfter := s.capture.silent
	ocrAfter := s.capture.ocrOnly
	s.capture.mu.Unlock()
	if silentAfter || ocrAfter {
		t.Errorf("failed StartSilent left stale flags: silent=%v ocrOnly=%v", silentAfter, ocrAfter)
	}

	if err := s.StartOCR(); err == nil {
		t.Fatal("StartOCR without wails should fail")
	}
	s.capture.mu.Lock()
	silentAfter = s.capture.silent
	ocrAfter = s.capture.ocrOnly
	s.capture.mu.Unlock()
	if silentAfter || ocrAfter {
		t.Errorf("failed StartOCR left stale flags: silent=%v ocrOnly=%v", silentAfter, ocrAfter)
	}
}

func TestCaptureSessionErrorsWhenInactive(t *testing.T) {
	s := &Service{shots: capture.NewStore()}
	if _, err := s.FrameDataURL(0); err == nil {
		t.Error("FrameDataURL without active session should error")
	}
	if err := s.Commit(0, 0, 0, 10, 10); err == nil {
		t.Error("Commit without active session should error")
	}
	if _, err := s.captureRegion(0, 0, 0, 0, 10); err == nil {
		t.Error("captureRegion with empty width should error")
	}
}
