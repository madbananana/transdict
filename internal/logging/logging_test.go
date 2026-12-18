package logging

import (
	"errors"
	"fmt"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestSetupAtMirrorsTheLog(t *testing.T) {
	defer func() {
		log.SetOutput(os.Stderr)
		_ = Close()
	}()
	dir := t.TempDir()
	path, err := SetupAt(dir)
	if err != nil {
		t.Fatalf("SetupAt: %v", err)
	}
	if path != filepath.Join(dir, "transdict.log") {
		t.Errorf("path = %q", path)
	}
	log.Print("hello from the test")
	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("read: %v", err)
	}
	if !strings.Contains(string(data), "hello from the test") {
		t.Errorf("log file = %q, want the printed line", data)
	}
	if runtime.GOOS != "windows" {
		if st, err := os.Stat(path); err == nil && st.Mode().Perm() != 0o600 {
			t.Errorf("log file perms = %o, want 0600", st.Mode().Perm())
		}
		if st, err := os.Stat(dir); err == nil && st.Mode().Perm() != 0o700 {
			t.Errorf("log dir perms = %o, want 0700", st.Mode().Perm())
		}
	}
}

func TestSetupAtNeedsADirectory(t *testing.T) {
	if _, err := SetupAt(""); err == nil {
		t.Error("SetupAt(\"\") should fail")
	}
}

func TestDirIsThePlatformLogFolder(t *testing.T) {
	dir := Dir()
	if dir == "" {
		t.Fatal("Dir returned nothing")
	}
	switch runtime.GOOS {
	case "darwin":
		if !strings.HasSuffix(dir, filepath.Join("Library", "Logs", "Transdict")) {
			t.Errorf("Dir = %q", dir)
		}
	case "windows":
		if !strings.HasSuffix(dir, filepath.Join("Transdict", "logs")) {
			t.Errorf("Dir = %q", dir)
		}
	default:
		if !strings.HasSuffix(dir, filepath.Join("transdict", "logs")) {
			t.Errorf("Dir = %q", dir)
		}
	}
}

func TestDirForOS(t *testing.T) {
	if got := dirForOS("linux", "/home/u", "", ""); got != filepath.Join("/home/u", ".local", "state", "transdict", "logs") {
		t.Errorf("linux default = %q", got)
	}
	if got := dirForOS("linux", "/home/u", "", "/var/state"); got != filepath.Join("/var/state", "transdict", "logs") {
		t.Errorf("linux XDG_STATE_HOME = %q", got)
	}
	if got := dirForOS("darwin", "/Users/u", "", ""); got != filepath.Join("/Users/u", "Library", "Logs", "Transdict") {
		t.Errorf("darwin = %q", got)
	}
	if got := dirForOS("windows", `C:\Users\u`, `C:\Users\u\AppData\Local`, ""); !strings.HasSuffix(got, filepath.Join("Transdict", "logs")) {
		t.Errorf("windows = %q", got)
	}
}

func TestRedactMasksSecretsInLogs(t *testing.T) {
	defer func() {
		log.SetOutput(os.Stderr)
		_ = Close()
	}()
	dir := t.TempDir()
	path, err := SetupAt(dir)
	if err != nil {
		t.Fatalf("SetupAt: %v", err)
	}

	log.Printf("url=https://generativelanguage.googleapis.com/v1beta?key=AIzaSySecretKey12345678901234&x=1")
	log.Printf("baidu=https://aip.baidubce.com/ocr?access_token=24.secret.token&lang=zh")
	log.Printf("auth=Bearer sk-proj-supersecretkey123456")
	log.Printf("proxy=http://alice:hunter2@127.0.0.1:7890")
	log.Printf(`json={"apiKey":"secret-value-999","ok":true}`)

	data, err := os.ReadFile(path)
	if err != nil {
		t.Fatal(err)
	}
	got := string(data)
	for _, leak := range []string{
		"AIzaSySecretKey12345678901234",
		"24.secret.token",
		"sk-proj-supersecretkey123456",
		"hunter2",
		"secret-value-999",
	} {
		if strings.Contains(got, leak) {
			t.Errorf("log leaked secret %q:\n%s", leak, got)
		}
	}
	if !strings.Contains(got, "[REDACTED]") || !strings.Contains(got, "x=1") || !strings.Contains(got, `"ok":true`) {
		t.Errorf("redaction damaged non-secret context:\n%s", got)
	}
}

func TestRuntimeRotation(t *testing.T) {
	defer func() {
		log.SetOutput(os.Stderr)
		_ = Close()
	}()
	dir := t.TempDir()
	path, err := setupAtLimit(dir, 200)
	if err != nil {
		t.Fatalf("setupAtLimit: %v", err)
	}
	for i := range 20 {
		log.Printf("line-%02d-payload-padding-0123456789", i)
	}
	if _, err := os.Stat(path + ".1"); err != nil {
		t.Fatalf("expected rotated backup %s.1: %v", path, err)
	}
	cur, err := os.Stat(path)
	if err != nil {
		t.Fatalf("stat current log: %v", err)
	}
	if cur.Size() > 250 {
		t.Errorf("current log size = %d, expected runtime rotation near 200 bytes", cur.Size())
	}
}

func TestTailReadsLastLinesAcrossMultipleChunks(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "big.log")
	var sb strings.Builder
	for i := 1; i <= 500; i++ {
		fmt.Fprintf(&sb, "entry-%04d: %s\n", i, strings.Repeat("x", 40))
	}
	if err := os.WriteFile(path, []byte(sb.String()), 0o600); err != nil {
		t.Fatal(err)
	}

	got, err := Tail(path, 5)
	if err != nil {
		t.Fatalf("Tail: %v", err)
	}
	lines := strings.Split(got, "\n")
	if len(lines) != 5 {
		t.Fatalf("lines = %d, want 5", len(lines))
	}
	if !strings.HasPrefix(lines[0], "entry-0496:") || !strings.HasPrefix(lines[4], "entry-0500:") {
		t.Errorf("unexpected tail boundaries: first=%q last=%q", lines[0], lines[4])
	}

	// Empty file returns empty string with nil error.
	empty := filepath.Join(dir, "empty.log")
	if err := os.WriteFile(empty, nil, 0o600); err != nil {
		t.Fatal(err)
	}
	if got, err := Tail(empty, 10); err != nil || got != "" {
		t.Errorf("Tail(empty) = %q, %v", got, err)
	}

	// Missing file returns os.ErrNotExist.
	if _, err := Tail(filepath.Join(dir, "missing.log"), 10); !errors.Is(err, os.ErrNotExist) {
		t.Errorf("Tail(missing) err = %v, want os.ErrNotExist", err)
	}
	if _, err := Tail("", 10); err == nil {
		t.Error("Tail(\"\") should return error")
	}
}
