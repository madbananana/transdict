package cli

import (
	"log"
	"runtime"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"

	"transdict/internal/gui"
	"transdict/internal/l10n"
	"transdict/internal/selection"
	"transdict/internal/settings"
)

// toggleSelect flips 划词翻译 (automatic selection). The tray checkbox, its
// accelerator and the 通用 switch all read the same field, so one write keeps
// them in step.
func toggleSelect(cfg *settings.Store) {
	toggleSelectWithToast(cfg, gui.ShowToast)
}

func toggleSelectWithToast(cfg *settings.Store, toast func(string)) {
	next, err := cfg.Update(func(c *settings.Config) { c.MouseSelect = !c.MouseSelect })
	if err != nil {
		log.Printf("transdict: 切换自动划词: %v", err)
		return
	}
	if toast == nil {
		return
	}
	// A global shortcut can fire with nothing on screen, so the new state is
	// announced the way EasyDict announces it: 已开启划词翻译/已关闭划词翻译.
	if next.MouseSelect {
		toast(l10n.T("已开启划词翻译"))
	} else {
		toast(l10n.T("已关闭划词翻译"))
	}
}

// trayActions are what a menu entry does. They are values so the menu can be
// built — and its labels, keys and tick checked — without a running
// application; newTray is the only place that knows about the real services.
type trayActions struct {
	quit         func()
	capture      func()
	captureOCR   func()
	clipboardOCR func()
	ocrWindow    func()
	silentOCR    func()
	input        func()
	selection    func()
	toggleSelect func()
	clipboard    func()
	replace      func()
	polish       func()
	odict        func()
	history      func()
	settings     func()
	about        func()
	feedback     func()
	main         func()
	pin          func()
	update       func()
	set          func(apply func(*settings.Config))
}

// trayMenu draws the status-bar menu for one snapshot of the settings. Labels
// are read here, so a language or shortcut change has to rebuild it; SetMenu
// replaces the item list even while the menu is open.
func trayMenu(cur settings.Config, act trayActions) *application.Menu {
	item := func(name string, onClick func()) *application.MenuItem {
		return application.NewMenuItem(l10n.T(name)).OnClick(func(*application.Context) {
			if onClick != nil {
				onClick()
			}
		})
	}
	// A tray action shows the key that does the same thing. The accelerator is
	// native decoration — the Carbon/RegisterHotKey binding is what fires while
	// another app is in front — but the menu is where a user looks to learn it.
	keyed := func(m *application.MenuItem, slot string) *application.MenuItem {
		if keys := cur.Shortcuts[slot]; len(keys) > 0 && keys[0] != "" {
			m.SetAccelerator(keys[0])
		}
		return m
	}
	// A preference item only writes the store. The watchers installed in Main
	// are what repaint the windows and redraw this menu, so no item has to do
	// both — and a half-redrawn app is worse than a one-frame delay.
	// 菜单栏图标 is a checkmark pair rather than a select: both styles stay
	// visible and the tick says which one is drawing the status item.
	style := func(name, value string) *application.MenuItem {
		m := application.NewMenuItemCheckbox(l10n.T(name), cur.MenuBarIconStyle == value)
		m.OnClick(func(*application.Context) {
			if act.set != nil {
				act.set(func(c *settings.Config) { c.MenuBarIconStyle = value })
			}
		})
		return m
	}
	// 界面语言 and 主题 are checkmark groups for the same reason: the menu is the
	// only place these can be seen, so the tick has to name the live value.
	pick := func(name string, active bool, apply func(*settings.Config)) *application.MenuItem {
		m := application.NewMenuItemCheckbox(l10n.T(name), active)
		m.OnClick(func(*application.Context) {
			if act.set != nil {
				act.set(apply)
			}
		})
		return m
	}
	pin := application.NewMenuItemCheckbox(l10n.T("置顶译窗"), cur.Pinned)
	pin.OnClick(func(*application.Context) {
		if act.pin != nil {
			act.pin()
		}
	})

	// The OCR entries are a preference because they double the length of a menu
	// that is otherwise one shortcut per line; 显示 OCR 菜单项 is where Easydict
	// puts them too. Every platform here recognizes both a screenshot and a
	// picture on the pasteboard, so the trio is not macOS-only.
	items := []*application.MenuItem{
		keyed(item("截图翻译", act.capture), settings.SlotCapture),
		keyed(item("静默截图 OCR", act.silentOCR), settings.SlotSilentOCR),
	}
	if cur.ShowOCRMenu {
		items = append(items,
			keyed(item("截图 OCR", act.captureOCR), settings.SlotOCRShot),
			keyed(item("剪贴板 OCR", act.clipboardOCR), settings.SlotOCRClipboard),
			keyed(item("显示 OCR 窗口", act.ocrWindow), settings.SlotOCRWindow),
		)
	}
	// 开关划词翻译 is the one menu row that changes state instead of opening a
	// window, so it is a checkbox: the tick is the same stored switch the 通用
	// page shows, and its global shortcut flips it from any app.
	autoSelect := application.NewMenuItemCheckbox(l10n.T("开关划词翻译"), cur.MouseSelect)
	autoSelect.OnClick(func(*application.Context) {
		if act.toggleSelect != nil {
			act.toggleSelect()
		}
	})
	items = append(items,
		keyed(item("输入翻译", act.input), settings.SlotInput),
		keyed(item("划词翻译", act.selection), settings.SlotSelection),
	)
	// Auto selection reads the focused element's selection, so the entry exists
	// exactly where that read does: the macOS accessibility API and the Windows
	// UI Automation client.
	if selection.Pollable {
		items = append(items, keyed(autoSelect, settings.SlotToggleSelect))
	}
	items = append(items,
		keyed(item("剪贴板翻译", act.clipboard), settings.SlotClipboard),
		keyed(item("翻译并替换", act.replace), settings.SlotReplace),
		keyed(item("润色并替换", act.polish), settings.SlotPolish),
		keyed(item("鼠标取词", act.odict), settings.SlotODict),
		application.NewMenuItemSeparator(),
		pin,
		item("翻译历史记录", act.history),
		keyed(item("服务设置", act.settings), settings.SlotSettings),
		item("打开主窗口", act.main),
		application.NewSubmenu(l10n.T("界面语言"), application.NewMenuFromItems(
			pick("简体中文", cur.UILang == "zh-CN", func(c *settings.Config) { c.UILang = "zh-CN" }),
			pick("English", cur.UILang == "en", func(c *settings.Config) { c.UILang = "en" }),
		)),
		application.NewSubmenu(l10n.T("主题"), application.NewMenuFromItems(
			pick("跟随系统", cur.Theme == "auto", func(c *settings.Config) { c.Theme = "auto" }),
			pick("浅色", cur.Theme == "light", func(c *settings.Config) { c.Theme = "light" }),
			pick("深色", cur.Theme == "dark", func(c *settings.Config) { c.Theme = "dark" }),
		)),
	)
	// A menu bar icon only exists on macOS; elsewhere the tray is a window
	// taskbar icon that the style does not reach.
	if runtime.GOOS == "darwin" {
		items = append(items, application.NewSubmenu(l10n.T("菜单栏图标"), application.NewMenuFromItems(
			style("圆角", settings.MenuBarIconRounded),
			style("方形", settings.MenuBarIconSquare),
		)))
	}
	items = append(items,
		item("检查更新", act.update),
		// 关于 and 反馈 are the two entries Easydict keeps beside 检查更新: the
		// version and credits, and the place to report what is wrong.
		item("关于 Transdict", act.about),
		item("反馈", act.feedback),
		application.NewMenuItemSeparator(),
		item("退出 Transdict", act.quit),
	)
	return application.NewMenuFromItems(items[0], items[1:]...)
}

// trayGlyph picks the template image 菜单栏图标 names, falling back to the bare
// mark when the square variant was not embedded.
func trayGlyph(style string, bare, square []byte) []byte {
	if style == settings.MenuBarIconSquare && len(square) > 0 {
		return square
	}
	return bare
}

// trayStyleTracker serializes MenuBarIconStyle diffing across cfg.Watch
// notifications so the callback never races on captured style state.
type trayStyleTracker struct {
	mu    sync.Mutex
	style string
}

func (t *trayStyleTracker) changed(nextStyle string) bool {
	t.mu.Lock()
	defer t.mu.Unlock()
	if nextStyle == t.style {
		return false
	}
	t.style = nextStyle
	return true
}

type trayService interface {
	ipcTarget
	StartOCR() error
	OpenAbout()
	OpenFeedbackPage() error
	TogglePin() bool
}

func buildTrayActions(cfg *settings.Store, svc trayService, quit, onToggle func()) trayActions {
	return trayActions{
		quit: quit,
		capture: func() {
			if err := svc.Start(); err != nil {
				log.Printf("transdict: 截图: %v", err)
			}
		},
		captureOCR: func() {
			if err := svc.StartOCR(); err != nil {
				log.Printf("transdict: 截图 OCR: %v", err)
			}
		},
		clipboardOCR: func() {
			if err := svc.ClipboardOCR(); err != nil {
				log.Printf("transdict: 剪贴板 OCR: %v", err)
			}
		},
		ocrWindow: func() {
			if err := svc.OpenLastOCR(); err != nil {
				log.Printf("transdict: OCR 窗口: %v", err)
			}
		},
		silentOCR: func() {
			if err := svc.StartSilent(); err != nil {
				log.Printf("transdict: 静音 OCR: %v", err)
			}
		},
		input:        svc.OpenInput,
		toggleSelect: onToggle,
		selection: func() {
			if err := svc.CatchSelection(); err != nil {
				log.Printf("transdict: 划词: %v", err)
			}
		},
		clipboard: func() {
			if err := svc.ClipboardQuery(); err != nil {
				log.Printf("transdict: 剪贴板: %v", err)
			}
		},
		replace: func() {
			if err := svc.ReplaceSelection(); err != nil {
				log.Printf("transdict: 替换: %v", err)
			}
		},
		polish: func() {
			if err := svc.PolishReplaceSelection(); err != nil {
				log.Printf("transdict: 润色并替换: %v", err)
			}
		},
		odict: func() {
			if err := svc.WordUnderCursor(); err != nil {
				log.Printf("transdict: 取词: %v", err)
			}
		},
		history:  svc.OpenHistory,
		settings: svc.OpenSettings,
		about:    svc.OpenAbout,
		feedback: func() {
			if err := svc.OpenFeedbackPage(); err != nil {
				log.Printf("transdict: 反馈: %v", err)
			}
		},
		main: svc.OpenMain,
		pin:  func() { svc.TogglePin() },
		// The answer waits on a server and the panel waits on Show(), which has
		// to leave the main thread to appear; a menu callback is on it.
		update: func() { go svc.CheckUpdateNow() },
		set: func(apply func(*settings.Config)) {
			if _, err := cfg.Update(func(c *settings.Config) { apply(c) }); err != nil {
				log.Printf("transdict: 菜单写入设置失败: %v", err)
			}
		},
	}
}

func newTray(app *application.App, cfg *settings.Store, svc *gui.Service, icon, template, square, windowsIcon []byte) *application.SystemTray {
	tray := app.SystemTray.New()
	glyph := func(style string) []byte { return trayGlyph(style, template, square) }
	if runtime.GOOS == "darwin" && len(template) > 0 {
		tray.SetTemplateIcon(glyph(cfg.Get().MenuBarIconStyle))
	} else if runtime.GOOS == "windows" && len(windowsIcon) > 0 {
		tray.SetIcon(windowsIcon)
	} else {
		tray.SetIcon(icon)
	}
	tray.SetTooltip("Transdict")

	actions := buildTrayActions(cfg, svc, app.Quit, func() { toggleSelect(cfg) })

	// Windows opens the menu on right-click, so the left button is free. A
	// single click opens the translation window; a double click opens 设置.
	// Wails 3.0.0 does not deliver the left click itself, so the platform file
	// recovers it from the tray's window procedure.
	installTrayClick(tray, svc)

	tray.SetMenu(trayMenu(cfg.Get(), actions))
	l10n.OnChange(func() {
		tray.SetMenu(trayMenu(cfg.Get(), actions))
		// The settings and history pages redraw themselves in the new language;
		// the native title each window reports was written when it was created.
		svc.SyncWindowTitles()
	})
	// The menu draws the current shortcuts and the 置顶 tick, so a change made
	// in 服务设置 has to redraw it rather than wait for the next launch.
	tracker := &trayStyleTracker{style: cfg.Get().MenuBarIconStyle}
	cfg.Watch(func(next settings.Config) {
		tray.SetMenu(trayMenu(next, actions))
		if runtime.GOOS != "darwin" || !tracker.changed(next.MenuBarIconStyle) {
			return
		}
		nextStyle := next.MenuBarIconStyle
		application.InvokeAsync(func() { tray.SetTemplateIcon(glyph(nextStyle)) })
	})
	return tray
}
