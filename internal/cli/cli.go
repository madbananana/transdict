// Package cli assembles the application: it wires the subsystems together and
// hands the result to Wails. Everything below main.go is deliberately here so
// the binary entry point stays three lines.
package cli

import (
	"embed"
	"errors"
	"fmt"
	"log"
	"os"
	"runtime"
	"sync"
	"time"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"transdict/internal/autostart"
	"transdict/internal/capture"
	"transdict/internal/dock"
	"transdict/internal/gui"
	"transdict/internal/history"
	"transdict/internal/instance"
	"transdict/internal/l10n"
	"transdict/internal/logging"
	"transdict/internal/netp"
	"transdict/internal/ocr"
	"transdict/internal/query"
	"transdict/internal/selection"
	"transdict/internal/settings"
)

// autoUpdateEvery is how often a running tray app asks again. Six hours is
// frequent enough to catch a release the same day without turning the release
// feed into a heartbeat.
const autoUpdateEvery = 6 * time.Hour

var registerEventsOnce sync.Once

// registerEvents declares every Wails custom event and its payload type.
// RegisterEvent panics on duplicate registration, so sync.Once keeps it
// idempotent across tests and startup.
func registerEvents() {
	registerEventsOnce.Do(func() {
		application.RegisterEvent[query.Response](gui.EventResult)
		application.RegisterEvent[gui.Busy](gui.EventBusy)
		application.RegisterEvent[string](gui.EventCommand)
		application.RegisterEvent[string](gui.EventUILang)
		application.RegisterEvent[string](gui.EventTheme)
		application.RegisterEvent[application.Void](gui.EventConfig)
		application.RegisterEvent[gui.MenuAction](gui.EventMenuAction)
		application.RegisterEvent[gui.UpdateInfo](gui.EventUpdateChanged)
	})
}

// Main assembles and runs the app. Embedded assets arrive from package main
// because //go:embed paths are relative to the declaring package.
//
// trayIcon is an optional monochrome glyph: macOS menu bars want a template
// image the system tints for light and dark, not the coloured app icon. The
// square variant is the same mark framed by 菜单栏图标. The Windows tray has its
// own icon: the notification area asks for 16-24px, too small for the app
// icon's two glyphs.
func Main(version string, assets embed.FS, appIcon, trayIcon, squareTrayIcon, windowsTrayIcon []byte) {
	if len(os.Args) > 1 && (os.Args[1] == "-version" || os.Args[1] == "--version") {
		fmt.Println("transdict " + version)
		return
	}

	// Taking the lock before anything reads or writes the config is the point:
	// two copies editing the same file is how settings start disagreeing with
	// what is on screen, and both would claim the same global shortcuts.
	single, err := instance.Acquire()
	if err != nil {
		if errors.Is(err, instance.ErrBusy) {
			if nerr := instance.Notify(wakeCommand(os.Args)); nerr != nil {
				log.Printf("transdict: %v，且无法唤醒正在运行的实例: %v", err, nerr)
			}
			return
		}
		// A lock we could not read is not a reason to refuse to start.
		log.Printf("transdict: 单实例检查不可用: %v", err)
	}
	if single != nil {
		defer single.Close()
	}

	// 日志 belongs to the one process that owns the app: a wake-up launch exits
	// right after Notify, and letting it rotate the file would move the log out
	// from under the instance still writing to it.
	if _, err := logging.Setup(); err != nil {
		log.Printf("transdict: 日志文件不可用: %v", err)
	} else {
		defer func() { _ = logging.Close() }()
		log.Printf("transdict %s starting", version)
	}

	cfg, err := settings.NewStore()
	if err != nil {
		log.Printf("transdict: settings: %v", err)
		_ = logging.Close()
		os.Exit(1)
	}
	// A config outlives the services it names: it moves between platforms and
	// survives a build that dropped a kind. A row nothing can run is worse than
	// no row — 服务设置 would offer a switch that never turns on — so the dead
	// ones are removed at startup. The snapshot only answers whether the file
	// needs rewriting, which a first run on a healthy config should not do.
	if snap := cfg.Get(); query.Prune(&snap) > 0 {
		if _, err := cfg.Update(func(c *settings.Config) { query.Prune(c) }); err != nil {
			log.Printf("transdict: 无法清理本机不支持的服务: %v", err)
		}
	}
	shots := capture.NewStore()
	hist, err := history.NewStore()
	if err != nil {
		log.Printf("transdict: 历史不可用: %v", err)
	}

	// A login item is the operating system's fact, not ours. Adopting what it
	// reports keeps 通用 honest after a change made in 系统设置 or the registry.
	if next, changed := autostart.Reconcile(cfg.Get().LoginItem, autostart.Status()); changed {
		if _, err := cfg.Update(func(c *settings.Config) { c.LoginItem = next }); err != nil {
			log.Printf("transdict: 开机自启状态写入失败: %v", err)
		}
	}

	svc := gui.New(cfg, shots, hist, version)
	settingsSvc := gui.NewSettings(cfg, version)

	registerEvents()

	// The interface language is read before the app exists because Wails takes the
	// about-panel wording from Options at construction. Nothing is registered to
	// OnChange yet, so this first Set cannot redraw anything that is not there.
	l10n.Set(cfg.Get().UILang)

	opts := application.Options{
		Name:        "Transdict",
		Description: l10n.T("跨平台词典与翻译工具"),
		Services: []application.Service{
			application.NewService(svc),
			application.NewService(settingsSvc),
		},
		Assets: application.AssetOptions{
			Handler: application.AssetFileServerFS(assets),
		},
		Mac: application.MacOptions{
			ApplicationShouldTerminateAfterLastWindowClosed: false,
			// Wails applies this when the app finishes launching, so the stored
			// choice — not a later toggle — decides the first frame.
			ActivationPolicy: activationPolicy(cfg.Get().ShowInDock),
		},
	}
	// The packaged Windows build takes its icon from the resource compiler; a
	// dev run has no .syso, so this keeps the taskbar button branded there. It
	// is Windows-only because macOS takes the bundle icon.
	if runtime.GOOS == "windows" {
		opts.Icon = appIcon
	}
	app := application.New(opts)

	svc.Attach(app)

	// transdict:// links are how another program — Alfred, Raycast, a shell
	// script — hands the app a sentence. Wails reports the URL as an
	// application event on every platform; answering it in the floating panel
	// keeps the main window out of the way.
	app.Event.OnApplicationEvent(events.Common.ApplicationLaunchedWithUrl, func(e *application.ApplicationEvent) {
		if raw := e.Context().URL(); raw != "" {
			if err := svc.OpenLink(raw); err != nil {
				log.Printf("transdict: 链接 %s: %v", raw, err)
			}
		}
	})

	installAppMenu(app, cfg, svc)

	// The on-device recognizer loads its text model on the first request, which
	// costs ~12s on a cold macOS 26 process; without this the first 截图翻译 sits
	// there while every later one is instant. The delay leaves the launch alone
	// and the work is done on a throwaway image, never the screen.
	go func() {
		time.Sleep(2 * time.Second)
		ocr.Warm()
	}()

	// Re-launching while a copy is already up is how people try to bring the
	// window back, so the lock's request channel has to land in the same
	// places the tray menu offers.
	startIPCListener(single, svc)

	gui.NewMainWindow(app, cfg)

	// The tray is native chrome drawn once, so switching language means redrawing
	// the menu; the webview reloads its own tables instead.
	tray := newTray(app, cfg, svc, appIcon, trayIcon, squareTrayIcon, windowsTrayIcon)

	// 隐藏菜单栏图标 is chrome the user can turn off without a relaunch. The
	// status item can only be ordered out once the application loop is running,
	// so the stored choice is applied on ApplicationStarted — InvokeAsync here
	// would dispatch before there is a main thread and panic.
	if cfg.Get().HideMenuBarIcon {
		app.Event.OnApplicationEvent(events.Common.ApplicationStarted,
			func(*application.ApplicationEvent) { tray.Hide() })
	}

	watchRuntimeConfig(cfg, runtimeWatchHooks{
		applyOutbound: applyOutbound,
		configureSelection: func(c settings.Config) {
			selection.Configure(c.ForceCopy, c.ForceCopyKind, c.PreferAppleScriptAPI)
		},
		bindShortcuts: func() { bindShortcuts(app, cfg, svc) },
		setTrayHidden: func(hidden bool) {
			application.InvokeAsync(func() {
				if hidden {
					tray.Hide()
				} else {
					tray.Show()
				}
			})
		},
		emitUILang: func(lang string) { app.Event.Emit(gui.EventUILang, lang) },
		emitTheme:  func(theme string) { app.Event.Emit(gui.EventTheme, theme) },
		setDock: func(shown bool) {
			application.InvokeAsync(func() { dock.Set(shown) })
		},
	})

	// The automatic check waits on somebody else's server, so it gets its own
	// goroutine: a release host that is down must not delay a window. The alert
	// it may show is native chrome, so the question has to wait for the loop —
	// asking before ApplicationStarted has no main thread to draw it on. A tray
	// app can stay open for weeks, so the same check repeats instead of trusting
	// that the next launch is soon.
	app.Event.OnApplicationEvent(events.Common.ApplicationStarted,
		func(*application.ApplicationEvent) {
			go svc.AutoCheck()
			go func() {
				ticker := time.NewTicker(autoUpdateEvery)
				defer ticker.Stop()
				for range ticker.C {
					svc.AutoCheck()
				}
			}()
		})

	if err := app.Run(); err != nil {
		log.Printf("transdict: app run: %v", err)
		_ = logging.Close()
		os.Exit(1)
	}
}

// runtimeWatchHooks decouples the synchronized settings watcher from Wails and
// platform side effects so the diffing and concurrency behavior can be tested
// directly under -race.
type runtimeWatchHooks struct {
	applyOutbound      func(settings.Config)
	configureSelection func(settings.Config)
	bindShortcuts      func()
	setTrayHidden      func(hidden bool)
	emitUILang         func(lang string)
	emitTheme          func(theme string)
	setDock            func(shown bool)
}

// runtimeWatcher guards the last-applied snapshot across concurrent cfg.Watch
// notifications so independent callbacks never race on captured variables.
type runtimeWatcher struct {
	mu             sync.Mutex
	proxy          string
	timeout        int
	forceCopy      bool
	forceCopyKind  string
	preferAS       bool
	boundShortcuts map[string][]string
	hiddenTray     bool
	theme          string
	docked         bool
	hooks          runtimeWatchHooks
}

func watchRuntimeConfig(cfg *settings.Store, hooks runtimeWatchHooks) *runtimeWatcher {
	initCfg := cfg.Get()
	w := &runtimeWatcher{
		proxy:          initCfg.Proxy,
		timeout:        initCfg.Timeout,
		forceCopy:      initCfg.ForceCopy,
		forceCopyKind:  initCfg.ForceCopyKind,
		preferAS:       initCfg.PreferAppleScriptAPI,
		boundShortcuts: cloneShortcuts(initCfg.Shortcuts),
		hiddenTray:     initCfg.HideMenuBarIcon,
		theme:          initCfg.Theme,
		docked:         initCfg.ShowInDock,
		hooks:          hooks,
	}

	// Outbound routing, selection options, and global hotkeys are installed
	// once up front before any query runs, then updated on subsequent saves.
	if hooks.applyOutbound != nil {
		hooks.applyOutbound(initCfg)
	}
	if hooks.configureSelection != nil {
		hooks.configureSelection(initCfg)
	}
	if hooks.bindShortcuts != nil {
		hooks.bindShortcuts()
	}

	cfg.Watch(w.onConfig)
	return w
}

func (w *runtimeWatcher) onConfig(next settings.Config) {
	w.mu.Lock()
	outboundChanged := next.Proxy != w.proxy || next.Timeout != w.timeout
	if outboundChanged {
		w.proxy = next.Proxy
		w.timeout = next.Timeout
	}

	selChanged := next.ForceCopy != w.forceCopy ||
		next.ForceCopyKind != w.forceCopyKind ||
		next.PreferAppleScriptAPI != w.preferAS
	if selChanged {
		w.forceCopy = next.ForceCopy
		w.forceCopyKind = next.ForceCopyKind
		w.preferAS = next.PreferAppleScriptAPI
	}

	// Binding starts by unregistering every accelerator, so an unrelated edit —
	// a new target language, a pin, a theme — must not run it.
	shortcutsChanged := !sameShortcuts(w.boundShortcuts, next.Shortcuts)
	if shortcutsChanged {
		w.boundShortcuts = cloneShortcuts(next.Shortcuts)
	}

	trayHideChanged := next.HideMenuBarIcon != w.hiddenTray
	hiddenTray := next.HideMenuBarIcon
	if trayHideChanged {
		w.hiddenTray = hiddenTray
	}

	themeChanged := next.Theme != w.theme
	theme := next.Theme
	if themeChanged {
		w.theme = theme
	}

	dockChanged := next.ShowInDock != w.docked
	docked := next.ShowInDock
	if dockChanged {
		w.docked = docked
	}
	w.mu.Unlock()

	if outboundChanged && w.hooks.applyOutbound != nil {
		w.hooks.applyOutbound(next)
	}
	if selChanged && w.hooks.configureSelection != nil {
		w.hooks.configureSelection(next)
	}
	if shortcutsChanged && w.hooks.bindShortcuts != nil {
		w.hooks.bindShortcuts()
	}
	if trayHideChanged && w.hooks.setTrayHidden != nil {
		w.hooks.setTrayHidden(hiddenTray)
	}
	if l10n.Set(next.UILang) && w.hooks.emitUILang != nil {
		w.hooks.emitUILang(next.UILang)
	}
	if themeChanged && w.hooks.emitTheme != nil {
		w.hooks.emitTheme(theme)
	}
	if dockChanged && w.hooks.setDock != nil {
		w.hooks.setDock(docked)
	}
}

// applyOutbound moves the two network switches that belong to the process
// rather than to one window: where requests leave from, and how long a service
// may take answering. Providers construct their HTTP client per query and read
// the same numbers, so the next query after a save is enough — no restart.
func applyOutbound(cfg settings.Config) {
	if err := netp.Apply(cfg.Proxy); err != nil {
		log.Printf("transdict: %v", err)
	}
	netp.SetTimeout(settings.ClampTimeout(cfg.Timeout))
}

// activationPolicy is the macOS half of 在 Dock 中显示图标: an accessory app has
// no tile and no application menu, which is the default for a tool driven from
// the menu bar and global hotkeys.
func activationPolicy(showInDock bool) application.ActivationPolicy {
	if showInDock {
		return application.ActivationPolicyRegular
	}
	return application.ActivationPolicyAccessory
}
