// Package logging mirrors the process log to a per-user file, which is what
// EasyDict's 高级 → 日志 exposes: evidence for a user report without asking
// them to launch the app from a terminal.
package logging

import (
	"bytes"
	"errors"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
)

// maxBytes caps the active log file at 2 MiB. A rotated copy is kept as .1,
// which is one support session; anything older is noise.
const maxBytes = 2 << 20

const (
	defaultTailLines = 300
	maxTailLines     = 2000
	tailChunkSize    = 4096
	maxTailBytes     = 4 << 20
)

var (
	activeMu sync.Mutex
	activeW  *rotatingWriter
)

// Dir is where the platform keeps per-user logs:
//   - macOS:   ~/Library/Logs/Transdict
//   - Windows: %LOCALAPPDATA%\Transdict\logs
//   - Linux:   $XDG_STATE_HOME/transdict/logs (or ~/.local/state/transdict/logs)
//
// Empty means the machine would not name a home directory.
func Dir() string {
	home, _ := os.UserHomeDir()
	return dirForOS(runtime.GOOS, home, os.Getenv("LOCALAPPDATA"), os.Getenv("XDG_STATE_HOME"))
}

func dirForOS(goos, home, localAppData, xdgStateHome string) string {
	switch goos {
	case "windows":
		if strings.TrimSpace(localAppData) != "" {
			return filepath.Join(localAppData, "Transdict", "logs")
		}
		if home == "" {
			return ""
		}
		return filepath.Join(home, "AppData", "Local", "Transdict", "logs")
	case "darwin":
		if home == "" {
			return ""
		}
		return filepath.Join(home, "Library", "Logs", "Transdict")
	default:
		if strings.TrimSpace(xdgStateHome) != "" {
			return filepath.Join(xdgStateHome, "transdict", "logs")
		}
		if home == "" {
			return ""
		}
		return filepath.Join(home, ".local", "state", "transdict", "logs")
	}
}

// Path is the file Setup writes, for the debug window that reads it back.
func Path() string {
	dir := Dir()
	if dir == "" {
		return ""
	}
	return filepath.Join(dir, "transdict.log")
}

// Setup installs the file beside the console copy. `open -g` discards stderr,
// so without the file a shipped build explains nothing when something fails.
func Setup() (string, error) {
	return SetupAt(Dir())
}

// SetupAt is Setup for a named directory, which is what a test needs: the real
// one belongs to the person running the app.
func SetupAt(dir string) (string, error) {
	return setupAtLimit(dir, maxBytes)
}

func setupAtLimit(dir string, limit int64) (string, error) {
	if dir == "" {
		return "", errors.New("日志目录不可用")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	_ = os.Chmod(dir, 0o700)

	path := filepath.Join(dir, "transdict.log")
	rw, err := newRotatingWriter(path, limit)
	if err != nil {
		return "", err
	}

	activeMu.Lock()
	prev := activeW
	activeW = rw
	activeMu.Unlock()
	if prev != nil {
		_ = prev.Close()
	}

	log.SetOutput(&redactingWriter{dst: io.MultiWriter(os.Stderr, rw)})
	return path, nil
}

// Close flushes and closes the active log file handle if one was installed.
func Close() error {
	activeMu.Lock()
	rw := activeW
	activeW = nil
	activeMu.Unlock()
	if rw == nil {
		return nil
	}
	return rw.Close()
}

// Reveal opens the log directory in the platform's file manager, EasyDict's
// 在 Finder 中显示.
func Reveal() error {
	dir := Dir()
	if dir == "" {
		return errors.New("日志目录不可用")
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	var cmd *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		cmd = exec.Command("open", dir)
	case "windows":
		cmd = exec.Command("explorer", dir)
	default:
		cmd = exec.Command("xdg-open", dir)
	}
	return cmd.Start()
}

// Tail reads at most maxLines trailing lines from path by seeking backwards
// from EOF rather than loading the entire file into memory.
func Tail(path string, maxLines int) (string, error) {
	if strings.TrimSpace(path) == "" {
		return "", errors.New("日志文件不可用")
	}
	if maxLines <= 0 {
		maxLines = defaultTailLines
	}
	if maxLines > maxTailLines {
		maxLines = maxTailLines
	}

	f, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer f.Close()

	st, err := f.Stat()
	if err != nil {
		return "", err
	}
	size := st.Size()
	if size == 0 {
		return "", nil
	}

	// Ignore trailing CR/LF characters at EOF when counting lines.
	end := size
	var tailByte [1]byte
	for end > 0 {
		if _, err := f.ReadAt(tailByte[:], end-1); err != nil {
			return "", err
		}
		if tailByte[0] != '\n' && tailByte[0] != '\r' {
			break
		}
		end--
	}
	if end == 0 {
		return "", nil
	}

	var chunks [][]byte
	offset := end
	readTotal := int64(0)
	newlines := 0

	for offset > 0 && newlines < maxLines && readTotal < maxTailBytes {
		step := int64(tailChunkSize)
		if step > offset {
			step = offset
		}
		if remaining := maxTailBytes - readTotal; step > remaining {
			step = remaining
		}
		offset -= step
		buf := make([]byte, step)
		n, err := f.ReadAt(buf, offset)
		if err != nil && !errors.Is(err, io.EOF) {
			return "", err
		}
		buf = buf[:n]
		newlines += bytes.Count(buf, []byte{'\n'})
		chunks = append(chunks, buf)
		readTotal += int64(n)
	}

	// Reassemble chunks in forward order.
	joined := make([]byte, 0, readTotal)
	for i := len(chunks) - 1; i >= 0; i-- {
		joined = append(joined, chunks[i]...)
	}

	text := strings.ReplaceAll(string(joined), "\r\n", "\n")
	lines := strings.Split(text, "\n")
	if len(lines) > maxLines {
		lines = lines[len(lines)-maxLines:]
	}
	return strings.Join(lines, "\n"), nil
}

// rotatingWriter appends to path with 0600 permissions and rotates to path+".1"
// whenever a write would push the file past limit bytes.
type rotatingWriter struct {
	mu    sync.Mutex
	path  string
	limit int64
	file  *os.File
	size  int64
}

func newRotatingWriter(path string, limit int64) (*rotatingWriter, error) {
	if limit <= 0 {
		limit = maxBytes
	}
	if st, err := os.Stat(path); err == nil && st.Size() >= limit {
		_ = os.Rename(path, path+".1")
	}
	f, err := openLogFile(path, os.O_APPEND|os.O_CREATE|os.O_WRONLY)
	if err != nil {
		return nil, err
	}
	var size int64
	if st, err := f.Stat(); err == nil {
		size = st.Size()
	}
	return &rotatingWriter{path: path, limit: limit, file: f, size: size}, nil
}

func openLogFile(path string, flags int) (*os.File, error) {
	f, err := os.OpenFile(path, flags, 0o600)
	if err != nil {
		return nil, err
	}
	_ = os.Chmod(path, 0o600)
	return f, nil
}

func (w *rotatingWriter) Write(p []byte) (int, error) {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.file == nil {
		return 0, os.ErrClosed
	}
	if w.size > 0 && w.size+int64(len(p)) > w.limit {
		if err := w.rotateLocked(); err != nil {
			// Best-effort: continue writing if rotation fails.
			_ = err
		}
	}
	n, err := w.file.Write(p)
	w.size += int64(n)
	return n, err
}

func (w *rotatingWriter) rotateLocked() error {
	_ = w.file.Close()
	w.file = nil
	_ = os.Rename(w.path, w.path+".1")
	f, err := openLogFile(w.path, os.O_CREATE|os.O_TRUNC|os.O_WRONLY)
	if err != nil {
		return err
	}
	w.file = f
	w.size = 0
	return nil
}

func (w *rotatingWriter) Close() error {
	w.mu.Lock()
	defer w.mu.Unlock()
	if w.file == nil {
		return nil
	}
	err := w.file.Close()
	w.file = nil
	return err
}

type redactingWriter struct {
	dst io.Writer
}

func (r *redactingWriter) Write(p []byte) (int, error) {
	cleaned := Redact(string(p))
	_, err := io.WriteString(r.dst, cleaned)
	if err != nil {
		return 0, err
	}
	// Report len(p) per io.Writer contract even when redaction changed length.
	return len(p), nil
}

var (
	reQuerySecret = regexp.MustCompile(`(?i)([?&](?:key|api[_-]?key|access[_-]?token|token|client[_-]?secret|secret|auth[_-]?key|password|sig|signature)=)([^&\s"'` + "`" + `<>]+)`)
	reAuthHeader  = regexp.MustCompile(`(?i)((?:Authorization\s*:\s*)?(?:Bearer|Basic|DeepL-Auth-Key)\s+|(?:x-api-key|x-goog-api-key|X-Ca-Key)\s*:\s*)([A-Za-z0-9._~+/=-]{6,})`)
	reKnownAPIKey = regexp.MustCompile(`\b(?:sk-(?:proj-|ant-)?[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,})\b`)
	reJSONSecret  = regexp.MustCompile(`(?i)("(?:api_?key|secret|client_secret|access_token|password|cookie)"\s*:\s*")([^"]+)(")`)
	reURLUserInfo = regexp.MustCompile(`(?i)((?:https?|socks5h?)://)([^:@/\s]+:[^@/\s]+)(@)`)
)

// Redact replaces API keys, bearer tokens, secret URL query parameters, and
// embedded URL credentials with [REDACTED].
func Redact(s string) string {
	s = reQuerySecret.ReplaceAllString(s, "${1}[REDACTED]")
	s = reAuthHeader.ReplaceAllString(s, "${1}[REDACTED]")
	s = reKnownAPIKey.ReplaceAllString(s, "[REDACTED]")
	s = reJSONSecret.ReplaceAllString(s, "${1}[REDACTED]${3}")
	s = reURLUserInfo.ReplaceAllString(s, "${1}[REDACTED]${3}")
	return s
}
