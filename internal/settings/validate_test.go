package settings

import (
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
)

func TestStoreCloneIsolatesAllMutableFields(t *testing.T) {
	s := newTestStore(t)
	_, err := s.Update(func(c *Config) {
		c.OCR = []Provider{{ID: "o1", Kind: "vision", Extra: map[string]string{"k": "v"}}}
		c.AppShortcuts = map[string]string{AppActCopy: "cmd+shift+c"}
		c.Blocklist = []BlockedApp{{BundleID: "com.example.app", Name: "Example"}}
		c.AnkiMappings = []AnkiMapping{{Field: "Front", Template: "{Word}"}}
		c.WindowConfig = map[string]WindowOptions{WindowMain: {Input: true, LangBar: true}}
		c.Shortcuts = map[string][]string{SlotInput: {"alt+a"}}
		c.Selections = map[string][]string{ContextMain: {"tr-google"}}
	})
	if err != nil {
		t.Fatalf("Update: %v", err)
	}

	snap := s.Get()
	snap.OCR[0].Extra["k"] = "mutated"
	snap.OCR[0].Label = "mutated"
	snap.AppShortcuts[AppActCopy] = "cmd+x"
	snap.Blocklist[0].BundleID = "mutated"
	snap.AnkiMappings[0].Field = "Mutated"
	snap.WindowConfig[WindowMain] = WindowOptions{Input: false, LangBar: false}
	snap.Shortcuts[SlotInput][0] = "ctrl+z"
	snap.Selections[ContextMain][0] = "other"

	fresh := s.Get()
	if fresh.OCR[0].Extra["k"] != "v" {
		t.Errorf("OCR Extra leaked mutation: %q", fresh.OCR[0].Extra["k"])
	}
	if fresh.AppShortcuts[AppActCopy] != "cmd+shift+c" {
		t.Errorf("AppShortcuts leaked mutation: %q", fresh.AppShortcuts[AppActCopy])
	}
	if fresh.Blocklist[0].BundleID != "com.example.app" {
		t.Errorf("Blocklist leaked mutation: %q", fresh.Blocklist[0].BundleID)
	}
	if fresh.AnkiMappings[0].Field != "Front" {
		t.Errorf("AnkiMappings leaked mutation: %q", fresh.AnkiMappings[0].Field)
	}
	if !fresh.WindowConfig[WindowMain].Input || !fresh.WindowConfig[WindowMain].LangBar {
		t.Errorf("WindowConfig leaked mutation: %+v", fresh.WindowConfig[WindowMain])
	}
	if fresh.Shortcuts[SlotInput][0] != "alt+a" {
		t.Errorf("Shortcuts leaked mutation: %v", fresh.Shortcuts[SlotInput])
	}
	if fresh.Selections[ContextMain][0] != "tr-google" {
		t.Errorf("Selections leaked mutation: %v", fresh.Selections[ContextMain])
	}
}

func TestStoreUpdateDoesNotDivergeOnDiskError(t *testing.T) {
	dir := t.TempDir()
	// Make config.json.tmp a non-empty directory so os.WriteFile(tmp, ...) fails.
	path := filepath.Join(dir, "config.json")
	s, err := NewStoreAt(path)
	if err != nil {
		t.Fatalf("NewStoreAt: %v", err)
	}
	if err := os.Mkdir(path+".tmp", 0o700); err != nil {
		t.Fatalf("mkdir tmp blocker: %v", err)
	}

	watched := 0
	s.Watch(func(Config) { watched++ })

	before := s.Get().TargetLang
	_, err = s.Update(func(c *Config) {
		c.TargetLang = "fr"
	})
	if err == nil {
		t.Fatal("expected disk write failure, got nil")
	}
	if got := s.Get().TargetLang; got != before {
		t.Errorf("in-memory config diverged after failed write: got %q, want %q", got, before)
	}
	if watched != 0 {
		t.Errorf("watchers fired %d times on failed write, want 0", watched)
	}
}

func TestStoreUpdateSerializesWatchersAndIsolatesSnapshots(t *testing.T) {
	s := newTestStore(t)

	// Watcher captures unsynchronized state (just like cli.go watchers) and
	// mutates the snapshot it receives; under -race this catches concurrent
	// watcher invocation or shared mutable state.
	count := 0
	lastFont := ""
	s.Watch(func(cfg Config) {
		count++
		lastFont = cfg.ResultFont
		if cfg.AppShortcuts != nil {
			cfg.AppShortcuts[AppActCopy] = "corrupted"
		}
		if len(cfg.Blocklist) > 0 {
			cfg.Blocklist[0].BundleID = "corrupted"
		}
	})

	var wg sync.WaitGroup
	for i := range 10 {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			fonts := []string{"1", "2", "3", "4", "5"}
			if _, err := s.Update(func(c *Config) {
				c.ResultFont = fonts[i%len(fonts)]
			}); err != nil {
				t.Errorf("Update %d: %v", i, err)
			}
		}(i)
	}
	wg.Wait()

	if count != 10 {
		t.Errorf("watcher called %d times, want 10", count)
	}
	if lastFont == "" {
		t.Error("lastFont was never recorded")
	}
	if got := s.Get().AppShortcuts[AppActCopy]; got == "corrupted" {
		t.Error("watcher mutation leaked into store AppShortcuts")
	}
	if len(s.Get().Blocklist) > 0 && s.Get().Blocklist[0].BundleID == "corrupted" {
		t.Error("watcher mutation leaked into store Blocklist")
	}
}

func TestValidateAndNormalize(t *testing.T) {
	t.Run("normalizes valid config", func(t *testing.T) {
		cfg := Default()
		cfg.TargetLang = " ja "
		cfg.SourceLang = " "
		cfg.Proxy = " 127.0.0.1:7890 "
		cfg.Timeout = 2
		cfg.HTTPPort = " 9090 "
		cfg.UpdateURL = " https://releases.example.com/latest.json "
		cfg.MaxHeightPct = 77
		cfg.QueryIconMinLength = 25
		cfg.ClassicalMinLength = -5
		cfg.ResultFont = "l"
		cfg.AnkiEndpoint = " http://127.0.0.1:8765/ "
		cfg.Translate[0].BaseURL = " https://api.example.com/v1/ "
		cfg.Translate[0].APIKey = " sk-abc "

		if err := ValidateAndNormalize(&cfg); err != nil {
			t.Fatalf("ValidateAndNormalize: %v", err)
		}
		if cfg.TargetLang != "ja" || cfg.SourceLang != "auto" {
			t.Errorf("langs = %q/%q", cfg.SourceLang, cfg.TargetLang)
		}
		if cfg.Timeout != MinTimeout {
			t.Errorf("Timeout = %d, want %d", cfg.Timeout, MinTimeout)
		}
		if cfg.HTTPPort != "9090" {
			t.Errorf("HTTPPort = %q, want 9090", cfg.HTTPPort)
		}
		if cfg.MaxHeightPct != 70 || cfg.QueryIconMinLength != 20 || cfg.ClassicalMinLength != 0 {
			t.Errorf("clamped = %d/%d/%d", cfg.MaxHeightPct, cfg.QueryIconMinLength, cfg.ClassicalMinLength)
		}
		if cfg.ResultFont != "2" {
			t.Errorf("ResultFont = %q, want 2", cfg.ResultFont)
		}
		if cfg.AnkiEndpoint != "http://127.0.0.1:8765" {
			t.Errorf("AnkiEndpoint = %q", cfg.AnkiEndpoint)
		}
		if cfg.Translate[0].BaseURL != "https://api.example.com/v1" || cfg.Translate[0].APIKey != "sk-abc" {
			t.Errorf("provider normalized = %+v", cfg.Translate[0])
		}
	})

	t.Run("accepts loopback http update URL", func(t *testing.T) {
		for _, u := range []string{"http://127.0.0.1:8080/releases.json", "http://localhost:9000/feed", "http://[::1]:8080/feed"} {
			cfg := Default()
			cfg.UpdateURL = u
			if err := ValidateAndNormalize(&cfg); err != nil {
				t.Errorf("loopback URL %q rejected: %v", u, err)
			}
		}
	})

	t.Run("rejects invalid inputs", func(t *testing.T) {
		cases := []struct {
			name   string
			mutate func(*Config)
		}{
			{"empty target", func(c *Config) { c.TargetLang = "  " }},
			{"bad proxy", func(c *Config) { c.Proxy = "ftp://bad.example" }},
			{"bad http port", func(c *Config) { c.HTTPPort = "70000" }},
			{"remote http update URL", func(c *Config) { c.UpdateURL = "http://evil.example.com/update.json" }},
			{"non-url update URL", func(c *Config) { c.UpdateURL = "not-a-url" }},
			{"same first/second lang", func(c *Config) { c.FirstLang = "en"; c.SecondLang = "en" }},
			{"hide tray without shortcut", func(c *Config) {
				c.HideMenuBarIcon = true
				c.Shortcuts[SlotInput] = nil
				c.Shortcuts[SlotSelection] = nil
			}},
			{"bad shortcut", func(c *Config) { c.Shortcuts[SlotInput] = []string{"notamod+a"} }},
			{"bad app shortcut", func(c *Config) { c.AppShortcuts[AppActCopy] = "justkey" }},
		}
		for _, tc := range cases {
			cfg := Default()
			tc.mutate(&cfg)
			if err := ValidateAndNormalize(&cfg); err == nil {
				t.Errorf("%s: expected error, got nil", tc.name)
			}
		}
	})
}

func TestRedactedMasksSecretsWithoutMutatingOriginal(t *testing.T) {
	cfg := Default()
	cfg.Proxy = "http://alice:hunter2@127.0.0.1:7890"
	cfg.UpdateURL = "https://updates.example.com/feed?token=topsecret&v=1"
	cfg.Translate = []Provider{{
		ID:      "tr-1",
		Kind:    "openai",
		APIKey:  "sk-live-secret",
		Secret:  "my-secret",
		BaseURL: "https://api.example.com/v1?key=inline-key",
		Extra: map[string]string{
			FieldCookie: "SID=cookie-secret",
			"authToken": "tok-123",
			"region":    "ap-beijing",
		},
	}}

	red := Redacted(cfg)
	if red.Translate[0].APIKey != RedactedPlaceholder {
		t.Errorf("APIKey = %q", red.Translate[0].APIKey)
	}
	if red.Translate[0].Secret != RedactedPlaceholder {
		t.Errorf("Secret = %q", red.Translate[0].Secret)
	}
	if red.Translate[0].Extra[FieldCookie] != RedactedPlaceholder {
		t.Errorf("cookie = %q", red.Translate[0].Extra[FieldCookie])
	}
	if red.Translate[0].Extra["authToken"] != RedactedPlaceholder {
		t.Errorf("authToken = %q", red.Translate[0].Extra["authToken"])
	}
	if red.Translate[0].Extra["region"] != "ap-beijing" {
		t.Errorf("non-secret Extra was masked: %q", red.Translate[0].Extra["region"])
	}
	if strings.Contains(red.Proxy, "hunter2") {
		t.Errorf("Proxy still contains password: %q", red.Proxy)
	}
	if strings.Contains(red.UpdateURL, "topsecret") {
		t.Errorf("UpdateURL still contains token: %q", red.UpdateURL)
	}
	if strings.Contains(red.Translate[0].BaseURL, "inline-key") {
		t.Errorf("BaseURL still contains key: %q", red.Translate[0].BaseURL)
	}

	// Original must remain untouched.
	if cfg.Translate[0].APIKey != "sk-live-secret" || cfg.Translate[0].Extra[FieldCookie] != "SID=cookie-secret" {
		t.Error("Redacted mutated the caller's Config")
	}
}
