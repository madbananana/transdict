package cli

import (
	"errors"
	"path/filepath"
	"runtime"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"

	"transdict/internal/gui"
	"transdict/internal/l10n"
	"transdict/internal/selection"
	"transdict/internal/settings"
	"transdict/internal/shortcut"
)

// The default is the menu-bar app: a Dock tile is what the user opts into, and
// getting the polarity wrong turns every launch into a normal application.
func TestActivationPolicyFollowsTheDockSwitch(t *testing.T) {
	if got := activationPolicy(false); got != application.ActivationPolicyAccessory {
		t.Errorf("hidden = %d, want the accessory policy", got)
	}
	if got := activationPolicy(true); got != application.ActivationPolicyRegular {
		t.Errorf("shown = %d, want the regular policy", got)
	}
}

// Rebinding only on a real shortcut change keeps an unrelated settings edit from
// unregistering every global accelerator and registering it again.
func TestSameShortcuts(t *testing.T) {
	base := map[string][]string{
		"input":   {"alt+shift+d"},
		"capture": {"alt+shift+t", "ctrl+alt+t"},
	}
	same := map[string][]string{
		"capture": {"alt+shift+t", "ctrl+alt+t"},
		"input":   {"alt+shift+d"},
	}
	if !sameShortcuts(base, same) {
		t.Error("相同的槽位与顺序被判为不同，会导致每次保存都重绑快捷键")
	}

	cases := map[string]map[string][]string{
		"改了一个组合键":   {"input": {"alt+shift+e"}, "capture": {"alt+shift+t", "ctrl+alt+t"}},
		"少了一个备用组合键": {"input": {"alt+shift+d"}, "capture": {"alt+shift+t"}},
		"多了一个槽位":    {"input": {"alt+shift+d"}, "capture": {"alt+shift+t", "ctrl+alt+t"}, "mini": {"alt+shift+m"}},
		"清空了一个槽位":   {"input": {}, "capture": {"alt+shift+t", "ctrl+alt+t"}},
		"顺序变了":      {"input": {"alt+shift+d"}, "capture": {"ctrl+alt+t", "alt+shift+t"}},
	}
	for name, changed := range cases {
		if sameShortcuts(base, changed) || sameShortcuts(changed, base) {
			t.Errorf("%s：应当判为不同，才能重新绑定", name)
		}
	}
}

// The tray is the only entry an accessory app has, so its labels, keys and 置顶
// tick are behaviour, not decoration: a shortcut that never appears in the menu
// is one the user has no way to discover.
func TestTrayMenuShowsEveryKeyedActionAndThePinTick(t *testing.T) {
	l10n.Set("zh-CN")
	cfg := settings.Default()
	cfg.Shortcuts = map[string][]string{
		settings.SlotCapture:   {"alt+shift+t"},
		settings.SlotSilentOCR: {"alt+shift+g"},
		settings.SlotInput:     {"alt+shift+d"},
		settings.SlotSelection: {"alt+shift+s"},
		settings.SlotClipboard: {"alt+shift+v"},
		settings.SlotReplace:   {"alt+shift+r"},
		settings.SlotPolish:    {"alt+shift+p"},
		settings.SlotODict:     {"alt+shift+w"},
		settings.SlotSettings:  {"alt+shift+o"},
	}
	cfg.Pinned = true
	menu := trayMenu(cfg, trayActions{})

	labels := map[string]string{
		settings.SlotCapture:   "截图翻译",
		settings.SlotSilentOCR: "静默截图 OCR",
		settings.SlotInput:     "输入翻译",
		settings.SlotSelection: "划词翻译",
		settings.SlotClipboard: "剪贴板翻译",
		settings.SlotReplace:   "翻译并替换",
		settings.SlotPolish:    "润色并替换",
		settings.SlotODict:     "鼠标取词",
		settings.SlotSettings:  "服务设置",
	}
	for slot, label := range labels {
		it := menu.FindByLabel(l10n.T(label))
		if it == nil {
			t.Fatalf("菜单缺少 %q", label)
		}
		// The accelerator is native decoration with platform-specific spelling,
		// so the expectation comes from the same parser the menu used.
		want := application.NewMenuItem("probe").SetAccelerator(cfg.Shortcuts[slot][0]).GetAccelerator()
		if got := it.GetAccelerator(); got != want {
			t.Errorf("%s 的快捷键 = %q, want %q", label, got, want)
		}
	}

	pin := menu.FindByLabel(l10n.T("置顶译窗"))
	if pin == nil {
		t.Fatal("菜单缺少 置顶译窗")
	}
	if !pin.IsCheckbox() || !pin.Checked() {
		t.Errorf("置顶译窗 = checkbox:%v checked:%v, want 勾选的复选框", pin.IsCheckbox(), pin.Checked())
	}
	for _, name := range []string{"界面语言", "主题", "翻译历史记录", "退出 Transdict",
		"截图 OCR", "剪贴板 OCR", "显示 OCR 窗口", "关于 Transdict", "反馈"} {
		if menu.FindByLabel(l10n.T(name)) == nil {
			t.Errorf("菜单缺少 %q", name)
		}
	}
	// 菜单栏图标 is a menu bar concept and stays macOS-only; 开关划词翻译 exists
	// wherever the focused element's selection can be read without side effects.
	if darwin := runtime.GOOS == "darwin"; darwin != (menu.FindByLabel(l10n.T("菜单栏图标")) != nil) {
		t.Errorf("菜单栏图标 在 %s 上的出现与否不对", runtime.GOOS)
	}
	if selection.Pollable != (menu.FindByLabel(l10n.T("开关划词翻译")) != nil) {
		t.Errorf("开关划词翻译 在 %s 上的出现与否不对", runtime.GOOS)
	}
}

// 显示 OCR 菜单项 off leaves the translation entries alone; a menu that still
// showed the OCR trio would be longer for something the user turned off.
func TestTrayMenuFollowsTheOCRMenuSwitch(t *testing.T) {
	cfg := settings.Default()
	if !cfg.ShowOCRMenu {
		t.Fatal("显示 OCR 菜单项 应当默认开启")
	}
	trio := []string{"截图 OCR", "剪贴板 OCR", "显示 OCR 窗口"}
	menu := trayMenu(cfg, trayActions{})
	for _, label := range trio {
		if menu.FindByLabel(l10n.T(label)) == nil {
			t.Errorf("默认菜单缺少 %q", label)
		}
	}
	cfg.ShowOCRMenu = false
	menu = trayMenu(cfg, trayActions{})
	for _, label := range trio {
		if menu.FindByLabel(l10n.T(label)) != nil {
			t.Errorf("关闭后菜单仍显示 %q", label)
		}
	}
	if menu.FindByLabel(l10n.T("截图翻译")) == nil {
		t.Error("关闭 OCR 菜单项不应影响截图翻译")
	}
}

// The style is a pair of embedded images; a build without the square one must
// keep drawing the bare mark rather than hand SetTemplateIcon nothing.
func TestTrayGlyphFollowsTheIconStyle(t *testing.T) {
	bare, square := []byte("bare"), []byte("square")
	if got := trayGlyph(settings.MenuBarIconRounded, bare, square); string(got) != "bare" {
		t.Errorf("圆角 = %q", got)
	}
	if got := trayGlyph(settings.MenuBarIconSquare, bare, square); string(got) != "square" {
		t.Errorf("方形 = %q", got)
	}
	if got := trayGlyph(settings.MenuBarIconSquare, bare, nil); string(got) != "bare" {
		t.Errorf("缺少方形图片时 = %q, want 退回圆角", got)
	}
}

// 菜单栏图标 is the only place the style can be chosen, so both entries stay
// visible and the tick follows the stored value — a menu with neither entry
// ticked would not say which icon is drawing the status item.
func TestTrayMenuTicksTheMenuBarIconStyle(t *testing.T) {
	cfg := settings.Default()
	if cfg.MenuBarIconStyle != settings.MenuBarIconRounded {
		t.Fatalf("默认图标样式 = %q, want rounded", cfg.MenuBarIconStyle)
	}
	if runtime.GOOS != "darwin" {
		menu := trayMenu(cfg, trayActions{})
		if menu.FindByLabel(l10n.T("圆角")) != nil || menu.FindByLabel(l10n.T("方形")) != nil {
			t.Fatalf("非 macOS 托盘不应包含菜单栏图标样式项")
		}
		return
	}
	check := func(cfg settings.Config, name string, want bool) {
		t.Helper()
		it := trayMenu(cfg, trayActions{}).FindByLabel(l10n.T(name))
		if it == nil {
			t.Fatalf("菜单缺少 %q", name)
		}
		if !it.IsCheckbox() || it.Checked() != want {
			t.Errorf("%s = checkbox:%v checked:%v, want checked:%v", name, it.IsCheckbox(), it.Checked(), want)
		}
	}
	check(cfg, "圆角", true)
	check(cfg, "方形", false)

	cfg.MenuBarIconStyle = settings.MenuBarIconSquare
	check(cfg, "圆角", false)
	check(cfg, "方形", true)
}

// 界面语言 and 主题 are tick groups too: the menu is where these values are
// read, so every option stays visible and only the live one carries the tick.
func TestTrayMenuTicksLanguageAndTheme(t *testing.T) {
	cfg := settings.Default()
	check := func(cfg settings.Config, name string, want bool) {
		t.Helper()
		it := trayMenu(cfg, trayActions{}).FindByLabel(l10n.T(name))
		if it == nil {
			t.Fatalf("菜单缺少 %q", name)
		}
		if !it.IsCheckbox() || it.Checked() != want {
			t.Errorf("%s = checkbox:%v checked:%v, want checked:%v", name, it.IsCheckbox(), it.Checked(), want)
		}
	}
	cfg.UILang, cfg.Theme = "zh-CN", "auto"
	check(cfg, "简体中文", true)
	check(cfg, "English", false)
	check(cfg, "跟随系统", true)
	check(cfg, "浅色", false)
	check(cfg, "深色", false)

	cfg.UILang, cfg.Theme = "en", "dark"
	l10n.Set("en")
	defer l10n.Set("zh-CN")
	check(cfg, "English", true)
	check(cfg, "深色", true)
	check(cfg, "跟随系统", false)
	check(cfg, "浅色", false)
}

// A cleared shortcut must leave the menu item bare rather than showing a key
// that no longer fires.
func TestTrayMenuOmitsClearedShortcuts(t *testing.T) {
	cfg := settings.Default()
	cfg.Shortcuts[settings.SlotInput] = nil
	cfg.Shortcuts[settings.SlotCapture] = []string{""}
	menu := trayMenu(cfg, trayActions{})
	for _, label := range []string{"输入翻译", "截图翻译"} {
		it := menu.FindByLabel(l10n.T(label))
		if it == nil {
			t.Fatalf("菜单缺少 %q", label)
		}
		if got := it.GetAccelerator(); got != "" {
			t.Errorf("%s 已清除快捷键，菜单却显示 %q", label, got)
		}
	}
}

// A second launch names the window it wants; anything else — Finder's -psn
// argument, a stray flag — brings up the panel rather than being mistaken for
// a window name.
func TestWakeCommandReadsOnlyKnownWindowNames(t *testing.T) {
	cases := map[string]string{
		"main":      "main",
		"input":     "input",
		"settings":  "settings",
		"history":   "history",
		"clipboard": "clipboard",
		"select":    "select",
		"odict":     "odict",
		"replace":   "replace",
		"polish":    "polish",
		"silent":    "silent",
		"capture":   "capture",
		"ocr":       "ocr",
		"ocrwindow": "ocrwindow",
		"logs":      "logs",
		"update":    "update",
	}
	for arg, want := range cases {
		if got := wakeCommand([]string{"transdict", arg}); got != want {
			t.Errorf("wakeCommand(%q) = %q, 期望 %q", arg, got, want)
		}
	}
	for _, args := range [][]string{
		{"transdict"},
		{"transdict", "-psn_0_12345"},
		{"transdict", "clipfloats"},
		{"transdict", "clipfloat"},
		{"transdict", "--help"},
	} {
		if got := wakeCommand(args); got != "main" {
			t.Errorf("wakeCommand(%q) = %q, 期望默认 main", args, got)
		}
	}
}

func newTestStore(t *testing.T) *settings.Store {
	t.Helper()
	store, err := settings.NewStoreAt(filepath.Join(t.TempDir(), "config.json"))
	if err != nil {
		t.Fatalf("NewStoreAt: %v", err)
	}
	return store
}

func TestRegisterEventsIsIdempotent(t *testing.T) {
	registerEvents()
	registerEvents()
}

func TestAppAccelAndSameAppShortcuts(t *testing.T) {
	cfg := settings.Default()
	if got := appAccel(cfg, gui.ActRetry); got != "cmd+r" {
		t.Errorf("default retry accel = %q, want cmd+r", got)
	}
	cfg.AppShortcuts = map[string]string{gui.ActRetry: "alt+r", gui.ActPin: ""}
	if got := appAccel(cfg, gui.ActRetry); got != "alt+r" {
		t.Errorf("rebound retry accel = %q, want alt+r", got)
	}
	if got := appAccel(cfg, gui.ActPin); got != "" {
		t.Errorf("explicitly unbound pin accel = %q, want empty", got)
	}
	if got := appAccel(cfg, gui.ActCopy); got != settings.DefaultAppShortcuts()[gui.ActCopy] {
		t.Errorf("omitted copy accel = %q, want default", got)
	}

	a := map[string]string{gui.ActRetry: "cmd+r", gui.ActPin: "cmd+p"}
	b := map[string]string{gui.ActPin: "cmd+p", gui.ActRetry: "cmd+r"}
	if !sameAppShortcuts(a, b) {
		t.Error("identical app shortcut maps reported as different")
	}
	if sameAppShortcuts(a, map[string]string{gui.ActRetry: "cmd+r"}) {
		t.Error("different lengths reported as same")
	}
	if sameAppShortcuts(a, map[string]string{gui.ActRetry: "alt+r", gui.ActPin: "cmd+p"}) {
		t.Error("different values reported as same")
	}
}

func TestCloneShortcutsDeepCopiesSlices(t *testing.T) {
	if cloneShortcuts(nil) != nil {
		t.Error("cloneShortcuts(nil) should be nil")
	}
	orig := map[string][]string{"input": {"alt+a", "cmd+a"}}
	cloned := cloneShortcuts(orig)
	cloned["input"][0] = "ctrl+a"
	if orig["input"][0] != "alt+a" {
		t.Error("mutating clone mutated original slice")
	}
}

func TestBuildAppMenuStructureRelabelAndShortcutSync(t *testing.T) {
	defer l10n.Set("zh-CN")
	l10n.Set("zh-CN")

	cfg := settings.Default()
	root := application.NewMenu()
	state := newAppMenuState(root, cfg)
	state.addShortcutsSubmenu(root, cfg, appMenuActions{})
	state.setLabel(nil, "ignored")
	if state.menu.FindByLabel("快捷键") == nil {
		t.Error("missing 快捷键 submenu")
	}
	if len(state.shortcutItems) != 15 {
		t.Errorf("shortcutItems count = %d, want 15", len(state.shortcutItems))
	}

	// Unchanged shortcuts must not trigger an update.
	if state.updateAppShortcuts(cfg) {
		t.Error("unchanged AppShortcuts should return false")
	}

	// Rebind retry shortcut and verify update + apply.
	cfg.AppShortcuts[gui.ActRetry] = "alt+r"
	if !state.updateAppShortcuts(cfg) {
		t.Error("changed AppShortcuts should return true")
	}
	state.applyAppShortcuts(cfg)
	want := application.NewMenuItem("probe").SetAccelerator("alt+r").GetAccelerator()
	if got := state.shortcutItems[gui.ActRetry].GetAccelerator(); got != want {
		t.Errorf("retry menu accelerator = %q, want %q", got, want)
	}

	// Language switch updates tracked menu labels.
	l10n.Set("en")
	state.relabel()
	if got := state.shortcutItems[gui.ActRetry].Label(); got != l10n.T("重试") {
		t.Errorf("relabelled retry item = %q, want %q", got, l10n.T("重试"))
	}

	// Concurrent updateAppShortcuts must be race-free.
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			c := settings.Default()
			if i%2 == 0 {
				c.AppShortcuts[gui.ActRetry] = "alt+r"
			} else {
				c.AppShortcuts[gui.ActRetry] = "cmd+r"
			}
			state.updateAppShortcuts(c)
		}(i)
	}
	wg.Wait()
}

func TestToggleSelectWithToastFlipsSettingAndNotifies(t *testing.T) {
	defer l10n.Set("zh-CN")
	l10n.Set("zh-CN")

	store := newTestStore(t)
	var messages []string
	notify := func(msg string) { messages = append(messages, msg) }

	toggleSelectWithToast(store, notify)
	if !store.Get().MouseSelect {
		t.Fatal("first toggle should turn MouseSelect on")
	}
	toggleSelectWithToast(store, notify)
	if store.Get().MouseSelect {
		t.Fatal("second toggle should turn MouseSelect off")
	}
	if len(messages) != 2 || messages[0] != "已开启划词翻译" || messages[1] != "已关闭划词翻译" {
		t.Errorf("toasts = %v, want [已开启划词翻译 已关闭划词翻译]", messages)
	}
}

func TestTrayStyleTrackerConcurrent(t *testing.T) {
	tracker := &trayStyleTracker{style: settings.MenuBarIconRounded}
	if tracker.changed(settings.MenuBarIconRounded) {
		t.Error("same style should report unchanged")
	}
	if !tracker.changed(settings.MenuBarIconSquare) {
		t.Error("different style should report changed")
	}
	var wg sync.WaitGroup
	for i := 0; i < 16; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			if i%2 == 0 {
				tracker.changed(settings.MenuBarIconRounded)
			} else {
				tracker.changed(settings.MenuBarIconSquare)
			}
		}(i)
	}
	wg.Wait()
}

func TestApplyOutboundHandlesValidAndInvalidProxy(t *testing.T) {
	cfg := settings.Default()
	cfg.Proxy = ""
	cfg.Timeout = 15
	applyOutbound(cfg)

	cfg.Proxy = "://bad-proxy"
	applyOutbound(cfg)
}

func TestWatchRuntimeConfigDiffsAndIsRaceFree(t *testing.T) {
	defer l10n.Set("zh-CN")
	l10n.Set("zh-CN")

	store := newTestStore(t)
	var (
		outboundCalls  atomic.Int32
		selectionCalls atomic.Int32
		shortcutCalls  atomic.Int32
		trayHideCalls  atomic.Int32
		langCalls      atomic.Int32
		themeCalls     atomic.Int32
		dockCalls      atomic.Int32
	)

	watchRuntimeConfig(store, runtimeWatchHooks{
		applyOutbound:      func(settings.Config) { outboundCalls.Add(1) },
		configureSelection: func(settings.Config) { selectionCalls.Add(1) },
		bindShortcuts:      func() { shortcutCalls.Add(1) },
		setTrayHidden:      func(bool) { trayHideCalls.Add(1) },
		emitUILang:         func(string) { langCalls.Add(1) },
		emitTheme:          func(string) { themeCalls.Add(1) },
		setDock:            func(bool) { dockCalls.Add(1) },
	})

	if outboundCalls.Load() != 1 || selectionCalls.Load() != 1 || shortcutCalls.Load() != 1 {
		t.Fatalf("initial hooks not invoked: outbound=%d sel=%d shortcuts=%d",
			outboundCalls.Load(), selectionCalls.Load(), shortcutCalls.Load())
	}

	// Unrelated change (Pinned) should not re-trigger any hook.
	if _, err := store.Update(func(c *settings.Config) { c.Pinned = !c.Pinned }); err != nil {
		t.Fatal(err)
	}
	if shortcutCalls.Load() != 1 || outboundCalls.Load() != 1 || themeCalls.Load() != 0 {
		t.Fatalf("unrelated update triggered hooks: shortcuts=%d outbound=%d theme=%d",
			shortcutCalls.Load(), outboundCalls.Load(), themeCalls.Load())
	}

	// Targeted changes should fire each corresponding hook once.
	if _, err := store.Update(func(c *settings.Config) {
		c.Timeout = 25
		c.ForceCopy = !c.ForceCopy
		c.Shortcuts[settings.SlotInput] = []string{"alt+shift+a"}
		c.HideMenuBarIcon = true
		c.UILang = "en"
		c.Theme = "dark"
		c.ShowInDock = true
	}); err != nil {
		t.Fatal(err)
	}

	if outboundCalls.Load() != 2 {
		t.Errorf("outboundCalls = %d, want 2", outboundCalls.Load())
	}
	if selectionCalls.Load() != 2 {
		t.Errorf("selectionCalls = %d, want 2", selectionCalls.Load())
	}
	if shortcutCalls.Load() != 2 {
		t.Errorf("shortcutCalls = %d, want 2", shortcutCalls.Load())
	}
	if trayHideCalls.Load() != 1 {
		t.Errorf("trayHideCalls = %d, want 1", trayHideCalls.Load())
	}
	if langCalls.Load() != 1 {
		t.Errorf("langCalls = %d, want 1", langCalls.Load())
	}
	if themeCalls.Load() != 1 {
		t.Errorf("themeCalls = %d, want 1", themeCalls.Load())
	}
	if dockCalls.Load() != 1 {
		t.Errorf("dockCalls = %d, want 1", dockCalls.Load())
	}

	// Concurrent store updates under -race must not trigger data races.
	var wg sync.WaitGroup
	for i := 0; i < 12; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			_, _ = store.Update(func(c *settings.Config) {
				if i%2 == 0 {
					c.Theme = "light"
					c.ShowInDock = false
					c.HideMenuBarIcon = false
				} else {
					c.Theme = "dark"
					c.ShowInDock = true
					c.HideMenuBarIcon = true
				}
			})
		}(i)
	}
	wg.Wait()
}

type stubIPCTarget struct {
	mu       sync.Mutex
	called   []string
	failErr  error
	updated  chan struct{}
	problems []shortcut.Problem
}

func (s *stubIPCTarget) record(name string) {
	s.mu.Lock()
	s.called = append(s.called, name)
	s.mu.Unlock()
}

func (s *stubIPCTarget) OpenMain()                     { s.record("main") }
func (s *stubIPCTarget) OpenInput()                    { s.record("input") }
func (s *stubIPCTarget) OpenSettings()                 { s.record("settings") }
func (s *stubIPCTarget) OpenHistory()                  { s.record("history") }
func (s *stubIPCTarget) OpenLogs()                     { s.record("logs") }
func (s *stubIPCTarget) OpenAbout()                    { s.record("about") }
func (s *stubIPCTarget) OpenFeedbackPage() error       { s.record("feedback"); return s.failErr }
func (s *stubIPCTarget) TogglePin() bool               { s.record("pin"); return true }
func (s *stubIPCTarget) ClipboardQuery() error         { s.record("clipboard"); return s.failErr }
func (s *stubIPCTarget) CatchSelection() error         { s.record("select"); return s.failErr }
func (s *stubIPCTarget) WordUnderCursor() error        { s.record("odict"); return s.failErr }
func (s *stubIPCTarget) ReplaceSelection() error       { s.record("replace"); return s.failErr }
func (s *stubIPCTarget) PolishReplaceSelection() error { s.record("polish"); return s.failErr }
func (s *stubIPCTarget) StartSilent() error            { s.record("silent"); return s.failErr }
func (s *stubIPCTarget) StartOCR() error               { s.record("ocrshot"); return s.failErr }
func (s *stubIPCTarget) ClipboardOCR() error           { s.record("ocr"); return s.failErr }
func (s *stubIPCTarget) OpenLastOCR() error            { s.record("ocrwindow"); return s.failErr }
func (s *stubIPCTarget) Start() error                  { s.record("capture"); return s.failErr }
func (s *stubIPCTarget) SetShortcutProblems(p []shortcut.Problem) {
	s.mu.Lock()
	s.problems = p
	s.mu.Unlock()
}
func (s *stubIPCTarget) CheckUpdateNow() {
	s.record("update")
	if s.updated != nil {
		select {
		case s.updated <- struct{}{}:
		default:
		}
	}
}

func TestDispatchIPCCommandRoutesEveryCommand(t *testing.T) {
	// Nil target must be a safe no-op.
	dispatchIPCCommand("main", nil)
	startIPCListener(nil, nil)

	cmds := []string{
		"input", "settings", "history", "clipboard", "select", "odict",
		"replace", "polish", "silent", "ocr", "ocrwindow", "logs", "capture",
		"update", "main", "unknown-fallback",
	}

	for _, fail := range []error{nil, errors.New("boom")} {
		stub := &stubIPCTarget{failErr: fail, updated: make(chan struct{}, 1)}
		ch := make(chan string, len(cmds))
		for _, cmd := range cmds {
			ch <- cmd
		}
		close(ch)
		serveIPCCommands(ch, stub)
		select {
		case <-stub.updated:
		case <-time.After(2 * time.Second):
			t.Fatal("timed out waiting for async update command")
		}
		stub.mu.Lock()
		got := len(stub.called)
		stub.mu.Unlock()
		if got != len(cmds) {
			t.Errorf("fail=%v: dispatched %d commands, want %d", fail, got, len(cmds))
		}
	}
}

func TestCustomizeStandardMenusTranslatesAndRelabels(t *testing.T) {
	defer l10n.Set("zh-CN")
	l10n.Set("zh-CN")

	appMenu := application.NewMenu()
	appMenu.AddRole(application.EditMenu)
	appMenu.AddRole(application.ViewMenu)
	appMenu.AddRole(application.WindowMenu)
	appMenu.AddRole(application.HelpMenu)

	state := newAppMenuState(appMenu, settings.Default())
	state.customizeStandardMenus(appMenu, appMenuActions{})

	for _, label := range []string{"编辑", "显示", "窗口", "帮助"} {
		if appMenu.FindByLabel(label) == nil {
			t.Errorf("standard menu missing %q", label)
		}
	}
	l10n.Set("en")
	state.relabel()
	for _, label := range []string{"Edit", "View", "Window", "Help"} {
		if appMenu.FindByLabel(label) == nil {
			t.Errorf("relabelled standard menu missing %q", label)
		}
	}
}

func TestBuildShortcutActionsAndRecordProblems(t *testing.T) {
	stub := &stubIPCTarget{}
	toggled := false
	actions := buildShortcutActions(stub, func() { toggled = true })
	actions.Capture()
	actions.Input()
	actions.Settings()
	actions.Clipboard()
	actions.SilentOCR()
	actions.OCRShot()
	actions.OCRClipboard()
	actions.OCRWindow()
	actions.Selection()
	actions.ToggleSelect()
	actions.Replace()
	actions.Polish()
	actions.ODict()

	if !toggled {
		t.Error("ToggleSelect callback did not fire")
	}
	if len(stub.called) != 12 {
		t.Errorf("shortcut actions called = %d, want 12", len(stub.called))
	}

	problems := []shortcut.Problem{
		{Accel: "", Err: "clear failed"},
		{Accel: "alt+a", Err: "already registered"},
	}
	recordShortcutProblems(stub, problems)
	if len(stub.problems) != 2 {
		t.Errorf("recorded problems = %d, want 2", len(stub.problems))
	}
}

func TestBuildTrayActionsAndCallbacks(t *testing.T) {
	store := newTestStore(t)
	for _, fail := range []error{nil, errors.New("boom")} {
		stub := &stubIPCTarget{failErr: fail, updated: make(chan struct{}, 1)}
		quitCalled := false
		toggleCalled := false
		act := buildTrayActions(store, stub, func() { quitCalled = true }, func() { toggleCalled = true })
		act.quit()
		act.capture()
		act.captureOCR()
		act.clipboardOCR()
		act.ocrWindow()
		act.silentOCR()
		act.input()
		act.toggleSelect()
		act.selection()
		act.clipboard()
		act.replace()
		act.polish()
		act.odict()
		act.history()
		act.settings()
		act.about()
		act.feedback()
		act.main()
		act.pin()
		act.update()
		act.set(func(c *settings.Config) { c.Theme = "dark" })

		select {
		case <-stub.updated:
		case <-time.After(2 * time.Second):
			t.Fatal("timed out waiting for tray update")
		}
		if !quitCalled || !toggleCalled {
			t.Errorf("quit=%v toggle=%v, want both true", quitCalled, toggleCalled)
		}
		if store.Get().Theme != "dark" {
			t.Errorf("theme = %q, want dark", store.Get().Theme)
		}
	}
}
