package cli

import (
	"log"

	"transdict/internal/instance"
)

// ipcTarget is the narrow surface single-instance wake commands dispatch to.
// *gui.Service implements it directly; tests can supply a lightweight stub.
type ipcTarget interface {
	OpenMain()
	OpenInput()
	OpenSettings()
	OpenHistory()
	OpenLogs()
	ClipboardQuery() error
	CatchSelection() error
	WordUnderCursor() error
	ReplaceSelection() error
	PolishReplaceSelection() error
	StartSilent() error
	ClipboardOCR() error
	OpenLastOCR() error
	Start() error
	CheckUpdateNow()
}

// wakeCommand is what a second launch asks the running copy to show or do. A
// name we do not recognise falls back to the panel: Finder, `open -a` and macOS
// itself pass arguments the user never typed (-psn_…), and all of them mean
// "come back". Naming a window explicitly is how a script reaches it without a
// global hotkey; select, odict and capture are the same idea for the actions
// that otherwise only a shortcut or the tray can start.
func wakeCommand(args []string) string {
	if len(args) > 1 {
		switch args[1] {
		case "main", "input", "settings", "history", "clipboard", "select", "odict", "replace", "polish", "silent", "capture", "ocr", "ocrwindow", "logs", "update":
			return args[1]
		}
	}
	return "main"
}

func startIPCListener(single *instance.Lock, target ipcTarget) {
	if single == nil || target == nil {
		return
	}
	go serveIPCCommands(single.Commands(), target)
}

func serveIPCCommands(cmds <-chan string, target ipcTarget) {
	for cmd := range cmds {
		dispatchIPCCommand(cmd, target)
	}
}

func dispatchIPCCommand(cmd string, target ipcTarget) {
	if target == nil {
		return
	}
	switch cmd {
	case "input":
		target.OpenInput()
	case "settings":
		target.OpenSettings()
	case "history":
		target.OpenHistory()
	case "clipboard":
		if err := target.ClipboardQuery(); err != nil {
			log.Printf("transdict: 剪贴板: %v", err)
		}
	case "select":
		if err := target.CatchSelection(); err != nil {
			log.Printf("transdict: 划词: %v", err)
		}
	case "odict":
		if err := target.WordUnderCursor(); err != nil {
			log.Printf("transdict: 取词: %v", err)
		}
	case "replace":
		if err := target.ReplaceSelection(); err != nil {
			log.Printf("transdict: 替换: %v", err)
		}
	case "polish":
		if err := target.PolishReplaceSelection(); err != nil {
			log.Printf("transdict: 润色并替换: %v", err)
		}
	case "silent":
		if err := target.StartSilent(); err != nil {
			log.Printf("transdict: 静音 OCR: %v", err)
		}
	case "ocr":
		if err := target.ClipboardOCR(); err != nil {
			log.Printf("transdict: 剪贴板 OCR: %v", err)
		}
	case "ocrwindow":
		if err := target.OpenLastOCR(); err != nil {
			log.Printf("transdict: OCR 窗口: %v", err)
		}
	case "logs":
		target.OpenLogs()
	case "capture":
		if err := target.Start(); err != nil {
			log.Printf("transdict: 截图: %v", err)
		}
	case "update":
		go target.CheckUpdateNow()
	default:
		target.OpenMain()
	}
}
