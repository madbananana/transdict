package cli

import (
	"log"

	"github.com/wailsapp/wails/v3/pkg/application"

	"transdict/internal/gui"
	"transdict/internal/settings"
	"transdict/internal/shortcut"
)

type shortcutTarget interface {
	Start() error
	OpenInput()
	OpenSettings()
	ClipboardQuery() error
	StartSilent() error
	StartOCR() error
	ClipboardOCR() error
	OpenLastOCR() error
	CatchSelection() error
	ReplaceSelection() error
	PolishReplaceSelection() error
	WordUnderCursor() error
	SetShortcutProblems([]shortcut.Problem)
}

func buildShortcutActions(target shortcutTarget, onToggle func()) shortcut.Actions {
	return shortcut.Actions{
		Capture:      func() { _ = target.Start() },
		Input:        target.OpenInput,
		Settings:     target.OpenSettings,
		Clipboard:    func() { _ = target.ClipboardQuery() },
		SilentOCR:    func() { _ = target.StartSilent() },
		OCRShot:      func() { _ = target.StartOCR() },
		OCRClipboard: func() { _ = target.ClipboardOCR() },
		OCRWindow:    func() { _ = target.OpenLastOCR() },
		Selection:    func() { _ = target.CatchSelection() },
		ToggleSelect: onToggle,
		Replace:      func() { _ = target.ReplaceSelection() },
		Polish:       func() { _ = target.PolishReplaceSelection() },
		ODict:        func() { _ = target.WordUnderCursor() },
	}
}

func recordShortcutProblems(target shortcutTarget, problems []shortcut.Problem) {
	for _, p := range problems {
		if p.Accel == "" {
			log.Printf("transdict: 清除旧快捷键失败: %s", p.Err)
			continue
		}
		log.Printf("transdict: %s 注册失败: %s", shortcut.Display(p.Accel), p.Err)
	}
	// The refusal is kept for the 快捷键 page: at launch there is no window to
	// tell, and a key owned by another app simply never fires.
	target.SetShortcutProblems(problems)
}

func bindShortcuts(app *application.App, cfg *settings.Store, svc *gui.Service) {
	actions := buildShortcutActions(svc, func() { toggleSelect(cfg) })
	problems := shortcut.Bind(app, cfg.Get(), actions)
	recordShortcutProblems(svc, problems)
}

// sameShortcuts reports whether two slot tables would bind the same keys.
// Order inside a slot matters: it is the order readAloud-style fallbacks and the
// tray show, and reordering should reach the native registration.
func sameShortcuts(a, b map[string][]string) bool {
	if len(a) != len(b) {
		return false
	}
	for slot, keys := range a {
		other, ok := b[slot]
		if !ok || len(keys) != len(other) {
			return false
		}
		for i := range keys {
			if keys[i] != other[i] {
				return false
			}
		}
	}
	return true
}

// cloneShortcuts makes an independent copy of a shortcut table so watcher
// state never aliases slices mutated elsewhere.
func cloneShortcuts(in map[string][]string) map[string][]string {
	if in == nil {
		return nil
	}
	out := make(map[string][]string, len(in))
	for slot, keys := range in {
		out[slot] = append([]string(nil), keys...)
	}
	return out
}
