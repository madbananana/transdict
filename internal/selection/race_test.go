package selection

import (
	"context"
	"sync"
	"testing"
	"time"
)

func TestConfigureIsRaceFreeWithWatchAndGrab(t *testing.T) {
	withPoll(t, func() (string, bool) { return "", false }, true, func() bool { return false })
	origCopy, origMenu, origCount, origWait := postCopy, pressCopyMenu, countChanges, waitFunc
	postCopy = func() error { return nil }
	pressCopyMenu = func() error { return ErrUnsupported }
	countChanges = func() int64 { return 1 }
	waitFunc = func(time.Duration) {}
	t.Cleanup(func() {
		postCopy, pressCopyMenu, countChanges, waitFunc = origCopy, origMenu, origCount, origWait
	})

	ctx, cancel := context.WithCancel(context.Background())
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		_ = Watch(ctx, time.Millisecond, func(string) {})
	}()

	wg.Add(1)
	go func() {
		defer wg.Done()
		for i := range 50 {
			Configure(i%2 == 0, "shortcut", i%3 == 0)
			time.Sleep(time.Millisecond)
		}
		cancel()
	}()

	wg.Wait()
}

func TestPointerWatchChecksEditableOffTapThreadForSelectAll(t *testing.T) {
	origNative, origSelf, origEditable := readNative, ownForeground, focusedEditable
	readNative = func() (string, bool) { return "hello", true }
	ownForeground = func() bool { return false }
	t.Cleanup(func() {
		readNative, ownForeground, focusedEditable = origNative, origSelf, origEditable
	})

	// Non-editable field must not report selectAll.
	focusedEditable = func() bool { return false }
	var got []string
	w := newPointerWatch(context.Background(), func(s string) { got = append(got, s) })
	w.fire(selectAll)
	w.wait()
	if len(got) != 0 {
		t.Fatalf("selectAll on non-editable field reported %v, want empty", got)
	}

	// Editable field reports selectAll.
	focusedEditable = func() bool { return true }
	w2 := newPointerWatch(context.Background(), func(s string) { got = append(got, s) })
	w2.fire(selectAll)
	w2.wait()
	if len(got) != 1 || got[0] != "hello" {
		t.Fatalf("selectAll on editable field reported %v, want [hello]", got)
	}
}
