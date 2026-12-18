package cli

import (
	"log"
	"maps"
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"

	"transdict/internal/gui"
	"transdict/internal/l10n"
	"transdict/internal/settings"
)

type appMenuActions struct {
	runMenuAction func(action string)
	openAbout     func()
	checkUpdate   func()
	openSettings  func()
	openFeedback  func()
}

// appMenuState holds the application menu, its source Chinese labels for live
// retitling, and the synchronized in-app shortcut table.
type appMenuState struct {
	menu          *application.Menu
	labels        map[*application.MenuItem]string
	shortcutItems map[string]*application.MenuItem

	mu       sync.Mutex
	boundApp map[string]string
}

// newAppMenuState initializes the label and shortcut tracking tables for an
// application menu bar.
func newAppMenuState(menu *application.Menu, cur settings.Config) *appMenuState {
	return &appMenuState{
		menu:          menu,
		labels:        map[*application.MenuItem]string{},
		shortcutItems: map[string]*application.MenuItem{},
		boundApp:      maps.Clone(cur.AppShortcuts),
	}
}

func (m *appMenuState) setLabel(item *application.MenuItem, text string) {
	if item == nil {
		return
	}
	item.SetLabel(l10n.T(text))
	m.labels[item] = text
}

func (m *appMenuState) addItem(menu *application.Menu, text string) *application.MenuItem {
	item := menu.Add(l10n.T(text))
	m.labels[item] = text
	return item
}

// addShortcutsSubmenu appends EasyDict's 快捷键 submenu and tracks each action's
// menu item for dynamic accelerator rebinding and live relabeling.
func (m *appMenuState) addShortcutsSubmenu(parent *application.Menu, cur settings.Config, act appMenuActions) {
	shortcuts := parent.AddSubmenu(l10n.T("快捷键"))
	// AddSubmenu returns the submenu, but the menu bar draws the item that
	// owns it; retitling the submenu object alone leaves "Shortcuts" behind.
	m.setLabel(parent.FindByLabel(l10n.T("快捷键")), "快捷键")
	addShortcut := func(text, action string) {
		item := m.addItem(shortcuts, text)
		item.SetAccelerator(appAccel(cur, action))
		item.OnClick(func(*application.Context) {
			if act.runMenuAction != nil {
				act.runMenuAction(action)
			}
		})
		m.shortcutItems[action] = item
	}
	addShortcut("清空查询内容", gui.ActClearInput)
	addShortcut("清空所有", gui.ActClearAll)
	addShortcut("复制文本", gui.ActCopy)
	addShortcut("复制第一个翻译结果", gui.ActCopyFirst)
	addShortcut("聚焦", gui.ActFocus)
	addShortcut("播放单词发音", gui.ActPlay)
	addShortcut("重试", gui.ActRetry)
	addShortcut("交换翻译语言", gui.ActToggle)
	// EasyDict groups the window keys apart from the page keys.
	shortcuts.AddSeparator()
	addShortcut("钉住窗口", gui.ActPin)
	addShortcut("隐藏", gui.ActHide)
	addShortcut("增大字体", gui.ActFontIncrease)
	addShortcut("减小字体", gui.ActFontDecrease)
	shortcuts.AddSeparator()
	addShortcut("通过 Google 搜索", gui.ActGoogle)
	addShortcut("在欧路词典中打开", gui.ActEudic)
	addShortcut("在苹果词典中打开", gui.ActAppleDic)
}

// buildAppMenu constructs the menu bar (编辑 / 显示 / 快捷键 / 窗口 / 帮助).
func buildAppMenu(cur settings.Config, act appMenuActions) *appMenuState {
	// EasyDict's menu bar is 编辑 / 显示 / 快捷键 / 窗口 / 帮助: there is no File
	// menu, Close lives in 窗口, and 快捷键 sits before 窗口 (MainMenuShortcutCommand).
	// The standard menus stay role-based — the roles are what wire AppKit's
	// selectors and the window list — so they are built here and translated
	// below rather than through DefaultApplicationMenu.
	appMenu := application.NewMenu()
	appMenu.AddRole(application.AppMenu)
	appMenu.AddRole(application.EditMenu)
	appMenu.AddRole(application.ViewMenu)

	state := newAppMenuState(appMenu, cur)
	state.addShortcutsSubmenu(appMenu, cur, act)
	appMenu.AddRole(application.WindowMenu)
	appMenu.AddRole(application.HelpMenu)

	// macOS keeps Preferences in the application menu, and that is where people
	// look for it (⌘,). Wails' default app menu has About and Quit but no
	// Preferences, so it is rebuilt with 设置… between them. About opens the
	// app's own 关于 page and 检查更新 sits beside it, as EasyDict's menu does.
	if top := appMenu.ItemAt(0); top != nil && top.GetSubmenu() != nil {
		sub := top.GetSubmenu()
		sub.Clear()
		about := state.addItem(sub, "关于 Transdict")
		about.OnClick(func(*application.Context) {
			if act.openAbout != nil {
				act.openAbout()
			}
		})
		updates := state.addItem(sub, "检查更新")
		updates.OnClick(func(*application.Context) {
			if act.checkUpdate != nil {
				go act.checkUpdate()
			}
		})
		sub.AddSeparator()
		prefs := state.addItem(sub, "设置…")
		prefs.SetAccelerator("cmd+,")
		prefs.OnClick(func(*application.Context) {
			if act.openSettings != nil {
				act.openSettings()
			}
		})
		sub.AddSeparator()
		sub.AddRole(application.ServicesMenu)
		sub.AddSeparator()
		sub.AddRole(application.Hide)
		sub.AddRole(application.HideOthers)
		sub.AddRole(application.UnHide)
		sub.AddSeparator()
		sub.AddRole(application.Quit)
		// The roles arrive with English titles; the rest of the app is in the
		// user's language, and the app menu is the first thing a macOS user
		// reads.
		for english, label := range map[string]string{
			"Services":       "服务",
			"Hide Transdict": "隐藏 Transdict",
			"Hide Others":    "隐藏其他",
			"Show All":       "全部显示",
			"Quit Transdict": "退出 Transdict",
		} {
			state.setLabel(sub.FindByLabel(english), label)
		}
	}

	// The standard menus are role-based but titled in English. EasyDict's bar
	// reads 编辑 / 显示 / 窗口 / 帮助 in a Chinese UI, so each title and the
	// title-bearing items Wails inserts are translated in place; the entries
	// AppKit injects itself (AutoFill, dictation, window tiling) follow the
	// bundle localizations declared in Info.plist.
	state.customizeStandardMenus(appMenu, act)

	return state
}

func (m *appMenuState) customizeStandardMenus(appMenu *application.Menu, act appMenuActions) {
	if top := appMenu.FindByLabel("Edit"); top != nil {
		m.setLabel(top, "编辑")
		if sub := top.GetSubmenu(); sub != nil {
			sub.Clear()
			// EasyDict's Edit menu has no Paste and Match Style and no Speech
			// submenu: it is the stock text-editing set.
			add := func(role application.Role, english, label string) {
				sub.AddRole(role)
				m.setLabel(sub.FindByLabel(english), label)
			}
			add(application.Undo, "Undo", "撤销")
			add(application.Redo, "Redo", "重做")
			sub.AddSeparator()
			add(application.Cut, "Cut", "剪切")
			add(application.Copy, "Copy", "拷贝")
			add(application.Paste, "Paste", "粘贴")
			add(application.Delete, "Delete", "删除")
			add(application.SelectAll, "Select All", "全选")
		}
	}

	// The stock View menu is a browser's: Reload takes ⌘R before the webview
	// can see it, which would shadow the window's own 重试, and its zoom would
	// fight the Aa sizes. A translation window only needs full screen.
	if top := appMenu.FindByLabel("View"); top != nil {
		m.setLabel(top, "显示")
		if sub := top.GetSubmenu(); sub != nil {
			sub.Clear()
			sub.AddRole(application.ToggleFullscreen)
			m.setLabel(sub.ItemAt(0), "进入全屏幕")
		}
	}

	if top := appMenu.FindByLabel("Window"); top != nil {
		m.setLabel(top, "窗口")
		if sub := top.GetSubmenu(); sub != nil {
			// Close belongs to the window menu on macOS (EasyDict's 窗口 starts
			// with 关闭), and the role is what makes AppKit add 全部关闭 beside
			// it and keep the live window list at the bottom.
			sub.Clear()
			add := func(role application.Role, english, label string) {
				sub.AddRole(role)
				m.setLabel(sub.FindByLabel(english), label)
			}
			add(application.CloseWindow, "Close", "关闭")
			add(application.Minimise, "Minimize", "最小化")
			add(application.Zoom, "Zoom", "缩放")
			sub.AddSeparator()
			add(application.Front, "Bring All to Front", "前置全部窗口")
		}
	}

	// EasyDict's Help menu is one 反馈 entry: a translation app has no manual to
	// read, and the issue tracker is where a wrong answer is reported.
	if top := appMenu.FindByLabel("Help"); top != nil {
		m.setLabel(top, "帮助")
		if sub := top.GetSubmenu(); sub != nil {
			sub.Clear()
			feedback := m.addItem(sub, "反馈")
			feedback.OnClick(func(*application.Context) {
				if act.openFeedback != nil {
					act.openFeedback()
				}
			})
		}
	}
}

// updateAppShortcuts records next.AppShortcuts under the state mutex and
// reports whether any menu accelerator changed.
func (m *appMenuState) updateAppShortcuts(next settings.Config) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	if sameAppShortcuts(m.boundApp, next.AppShortcuts) {
		return false
	}
	m.boundApp = maps.Clone(next.AppShortcuts)
	return true
}

// applyAppShortcuts applies the accelerators from next onto the menu items.
func (m *appMenuState) applyAppShortcuts(next settings.Config) {
	for action, item := range m.shortcutItems {
		item.SetAccelerator(appAccel(next, action))
	}
}

// relabel translates every tracked menu item to the active interface language.
func (m *appMenuState) relabel() {
	for item, text := range m.labels {
		item.SetLabel(l10n.T(text))
	}
}

func installAppMenu(app *application.App, cfg *settings.Store, svc *gui.Service) {
	state := buildAppMenu(cfg.Get(), appMenuActions{
		runMenuAction: svc.RunMenuAction,
		openAbout:     svc.OpenAbout,
		checkUpdate:   svc.CheckUpdateNow,
		openSettings:  svc.OpenSettings,
		openFeedback: func() {
			if err := svc.OpenFeedbackPage(); err != nil {
				log.Printf("transdict: 反馈: %v", err)
			}
		},
	})
	app.Menu.SetApplicationMenu(state.menu)

	// 快捷键 in 快捷键 is an app-internal table now, so a rebind in the settings
	// page has to reach the menu items already on screen. The items themselves
	// stay: only their key equivalents change.
	cfg.Watch(func(next settings.Config) {
		if !state.updateAppShortcuts(next) {
			return
		}
		snap := next
		application.InvokeAsync(func() {
			state.applyAppShortcuts(snap)
		})
	})

	l10n.OnChange(func() {
		application.InvokeAsync(func() {
			state.relabel()
			// AppKit takes a top-level menu's NSMenu title when the menu is
			// attached; retitling the items alone left 编辑/显示 above English
			// commands. Reattaching rebuilds the NSMenus from the model.
			app.Menu.SetApplicationMenu(state.menu)
		})
	})
}

// appAccel is the key a 快捷键 item carries: the stored one when the user
// rebound it, otherwise the EasyDict default. A stored empty string is a
// deliberate unbinding, so the item keeps its place in the menu with no key.
func appAccel(cur settings.Config, action string) string {
	if v, ok := cur.AppShortcuts[action]; ok {
		return v
	}
	return settings.DefaultAppShortcuts()[action]
}

// sameAppShortcuts reports whether a rebind would leave every menu item's key
// unchanged, so unrelated saves do not walk the menu on every settings write.
func sameAppShortcuts(a, b map[string]string) bool {
	if len(a) != len(b) {
		return false
	}
	for action, accel := range a {
		if b[action] != accel {
			return false
		}
	}
	return true
}
