package gui

import (
	"context"
	"image"
	"sync/atomic"
	"testing"
	"time"
)

func TestIconInReach(t *testing.T) {
	rect := image.Rect(100, 200, 140, 240) // centre 120,220
	cases := []struct {
		name string
		x, y float64
		want bool
	}{
		{"on the button", 110, 210, true},
		{"just inside the reach", 120 + queryIconReach - 1, 220, true},
		{"at the reach", 120 + queryIconReach, 220, true},
		{"just past it", 120 + queryIconReach + 1, 220, false},
		{"diagonally inside", 120 + 90, 220 + 90, true},
		{"diagonally outside", 120 + 110, 220 + 110, false},
	}
	for _, c := range cases {
		if got := iconInReach(rect, c.x, c.y); got != c.want {
			t.Errorf("%s: iconInReach(%v, %v) = %v, want %v", c.name, c.x, c.y, got, c.want)
		}
	}
}

func TestIconKeyActionFor(t *testing.T) {
	cases := []struct {
		name    string
		keyCode int
		flags   uint64
		want    iconKeyAction
	}{
		{"plain letter waits a beat", 0, 0, iconKeyDismissSoon},
		{"command chord dismisses at once", 15, flagCommand, iconKeyDismiss}, // ⌘R
		{"shift chord dismisses at once", 15, flagShift, iconKeyDismiss},
		{"⌘C keeps the button", keyCodeC, flagCommand, iconKeyKeep},
		{"⌘⇧C keeps it too", keyCodeC, flagCommand | flagShift, iconKeyKeep},
		{"lone command says nothing", 55, flagCommand, iconKeyKeep},
		{"lone shift says nothing", 56, flagShift, iconKeyKeep},
		{"shift + letter dismisses", 0, flagShift, iconKeyDismiss},
	}
	for _, c := range cases {
		if got := iconKeyActionFor(c.keyCode, c.flags); got != c.want {
			t.Errorf("%s: iconKeyActionFor(%d, %d) = %v, want %v", c.name, c.keyCode, c.flags, got, c.want)
		}
	}
}

func TestStopMouseSelectStopsTimersAndIconTap(t *testing.T) {
	var tapStopped atomic.Int32
	oldStop := iconTapStop
	iconTapStop = func() { tapStopped.Add(1) }
	defer func() { iconTapStop = oldStop }()

	ctx, cancel := context.WithCancel(context.Background())
	s := &Service{watchCancel: cancel}
	s.icon.mu.Lock()
	s.icon.text = "hello"
	s.icon.editable = true
	s.icon.hide = time.AfterFunc(time.Hour, func() {})
	s.icon.keyTimer = time.AfterFunc(time.Hour, func() {})
	s.icon.mu.Unlock()

	s.stopMouseSelect()

	select {
	case <-ctx.Done():
	default:
		t.Error("stopMouseSelect did not cancel watchCancel")
	}
	if tapStopped.Load() != 1 {
		t.Errorf("iconTapStop called %d times, want 1", tapStopped.Load())
	}
	s.icon.mu.Lock()
	defer s.icon.mu.Unlock()
	if s.icon.text != "" || s.icon.editable || s.icon.hide != nil || s.icon.keyTimer != nil {
		t.Errorf("query icon state not fully cleaned up: text=%q editable=%v hide=%v keyTimer=%v",
			s.icon.text, s.icon.editable, s.icon.hide != nil, s.icon.keyTimer != nil)
	}
}

func TestIconClickedAtChecksOwnWindowAsynchronously(t *testing.T) {
	oldStop := iconTapStop
	oldOwn := pointOverOwnWindow
	defer func() {
		iconTapStop = oldStop
		pointOverOwnWindow = oldOwn
	}()

	stoppedCh := make(chan struct{}, 2)
	iconTapStop = func() {
		select {
		case stoppedCh <- struct{}{}:
		default:
		}
	}

	// Clicking over our own window keeps the icon active.
	ownChecked := make(chan struct{}, 1)
	pointOverOwnWindow = func(x, y float64) bool {
		select {
		case ownChecked <- struct{}{}:
		default:
		}
		return true
	}

	s := &Service{}
	s.icon.mu.Lock()
	s.icon.text = "hello"
	s.icon.rect = image.Rect(100, 100, 130, 130)
	s.icon.mu.Unlock()

	s.iconClickedAt(300, 300)
	select {
	case <-ownChecked:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for async own-window check")
	}
	time.Sleep(30 * time.Millisecond)
	s.icon.mu.Lock()
	stillActive := s.icon.text == "hello"
	s.icon.mu.Unlock()
	if !stillActive {
		t.Error("click over own window should not dismiss query icon")
	}

	// Clicking outside our own window dismisses the icon and stops the event tap.
	pointOverOwnWindow = func(x, y float64) bool { return false }
	s.iconClickedAt(500, 500)
	select {
	case <-stoppedCh:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for query icon dismissal")
	}
	s.icon.mu.Lock()
	cleared := s.icon.text == ""
	s.icon.mu.Unlock()
	if !cleared {
		t.Error("click outside own window should clear icon text")
	}
}

func TestIconScrollAndKeyDismissal(t *testing.T) {
	oldStop := iconTapStop
	stoppedCh := make(chan struct{}, 4)
	iconTapStop = func() {
		select {
		case stoppedCh <- struct{}{}:
		default:
		}
	}
	defer func() { iconTapStop = oldStop }()

	s := &Service{}
	s.icon.mu.Lock()
	s.icon.text = "word"
	s.icon.mu.Unlock()

	// Scroll past threshold dismisses asynchronously.
	s.iconScrolled(queryIconScroll + 10)
	select {
	case <-stoppedCh:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for scroll dismissal")
	}

	// Plain key arms keyTimer and dismisses after queryIconKeyDelay.
	s.icon.mu.Lock()
	s.icon.text = "word2"
	s.icon.mu.Unlock()
	s.iconKeyDown(0, 0)
	select {
	case <-stoppedCh:
	case <-time.After(2 * time.Second):
		t.Fatal("timed out waiting for plain-key timer dismissal")
	}
}
