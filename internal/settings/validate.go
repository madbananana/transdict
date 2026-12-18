package settings

import (
	"errors"
	"net"
	"net/url"
	"slices"
	"strings"

	"transdict/internal/netp"
)

// RedactedPlaceholder replaces secret credentials in exported or diagnostic
// copies of a Config.
const RedactedPlaceholder = "[REDACTED]"

// ValidateAndNormalize checks user-supplied configuration values and normalizes
// whitespace, defaults, and numeric bounds in place. Both SettingsService.Save
// and Store.Import share this validator so invalid values cannot enter via any
// path.
func ValidateAndNormalize(cfg *Config) error {
	if cfg == nil {
		return errors.New("config is nil")
	}

	cfg.TargetLang = strings.TrimSpace(cfg.TargetLang)
	if cfg.TargetLang == "" {
		return errors.New("目标语言不能为空")
	}
	cfg.SourceLang = strings.TrimSpace(cfg.SourceLang)
	if cfg.SourceLang == "" {
		cfg.SourceLang = "auto"
	}

	cfg.Proxy = strings.TrimSpace(cfg.Proxy)
	if err := netp.Check(cfg.Proxy); err != nil {
		return err
	}

	cfg.Timeout = ClampTimeout(cfg.Timeout)

	port, err := NormalizeHTTPPort(cfg.HTTPPort)
	if err != nil {
		return err
	}
	cfg.HTTPPort = port

	cfg.UpdateURL = strings.TrimSpace(cfg.UpdateURL)
	if cfg.UpdateURL != "" {
		if err := validateUpdateURL(cfg.UpdateURL); err != nil {
			return err
		}
	}

	cfg.VocabularyDir = strings.TrimSpace(cfg.VocabularyDir)
	cfg.FirstLang = strings.TrimSpace(cfg.FirstLang)
	cfg.SecondLang = strings.TrimSpace(cfg.SecondLang)
	if cfg.FirstLang != "" && cfg.FirstLang == cfg.SecondLang {
		return errors.New("第一语言不能与第二语言相同")
	}

	cfg.DetectOptimize = strings.TrimSpace(cfg.DetectOptimize)
	switch cfg.DetectOptimize {
	case DetectOptimizeGoogle, DetectOptimizeBaidu:
	default:
		cfg.DetectOptimize = DetectOptimizeNone
	}

	if cfg.Shortcuts != nil {
		normalized := make(map[string][]string, len(cfg.Shortcuts))
		for slot, list := range cfg.Shortcuts {
			out := make([]string, 0, len(list))
			for _, raw := range list {
				accel := strings.ToLower(strings.TrimSpace(raw))
				if accel == "" {
					continue
				}
				if !validAccel(accel) {
					return errors.New("格式应为 ctrl+alt+a 这类组合键")
				}
				out = append(out, accel)
			}
			normalized[slot] = out
		}
		cfg.Shortcuts = normalized
	}

	if cfg.HideMenuBarIcon && !hasEntryShortcut(*cfg) {
		return errors.New("隐藏菜单栏图标前，请先给「输入翻译」或「划词翻译」设置快捷键")
	}

	cfg.AppShortcuts = WithAppShortcutDefaults(cfg.AppShortcuts)
	for action, raw := range cfg.AppShortcuts {
		accel := strings.ToLower(strings.TrimSpace(raw))
		if accel != "" && !validAccel(accel) {
			return errors.New("格式应为 ctrl+alt+a 这类组合键")
		}
		cfg.AppShortcuts[action] = accel
	}

	cfg.AnkiEndpoint = strings.TrimRight(strings.TrimSpace(cfg.AnkiEndpoint), "/")
	cfg.AnkiDeck = strings.TrimSpace(cfg.AnkiDeck)
	cfg.AnkiModel = strings.TrimSpace(cfg.AnkiModel)
	if len(cfg.AnkiMappings) > 0 {
		mappings := slices.Clone(cfg.AnkiMappings)
		for i := range mappings {
			mappings[i].Field = strings.TrimSpace(mappings[i].Field)
			mappings[i].Template = strings.TrimSpace(mappings[i].Template)
		}
		cfg.AnkiMappings = mappings
	}

	cfg.MaxHeightPct = ClampMaxHeightPct(cfg.MaxHeightPct)
	cfg.QueryIconMinLength = ClampQueryIconMinLength(cfg.QueryIconMinLength)
	cfg.ForceCopyKind = ClampForceCopyKind(cfg.ForceCopyKind)
	cfg.Pronunciation = ClampPronunciation(cfg.Pronunciation)
	if cfg.ClassicalMinLength < 0 {
		cfg.ClassicalMinLength = 0
	}

	switch cfg.MenuBarIconStyle {
	case MenuBarIconSquare:
	default:
		cfg.MenuBarIconStyle = MenuBarIconRounded
	}

	switch cfg.ResultFont {
	case "1", "2", "3", "4", "5":
	case "s", "m":
		cfg.ResultFont = "1"
	case "l":
		cfg.ResultFont = "2"
	default:
		cfg.ResultFont = "1"
	}

	cfg.Theme = strings.TrimSpace(cfg.Theme)
	if cfg.Theme == "" {
		cfg.Theme = "auto"
	}
	cfg.UILang = strings.TrimSpace(cfg.UILang)
	if cfg.UILang == "" {
		cfg.UILang = "zh-CN"
	}
	cfg.TTSAuto = strings.TrimSpace(cfg.TTSAuto)
	if cfg.TTSAuto == "" {
		cfg.TTSAuto = "off"
	}
	cfg.DefaultTTS = strings.TrimSpace(cfg.DefaultTTS)
	cfg.QueryIconExcludeLang = strings.TrimSpace(cfg.QueryIconExcludeLang)

	cfg.WindowConfig = MergeWindowConfig(cfg.WindowConfig, DefaultWindowConfig())
	cfg.OCR = normalizeProviders(cfg.OCR, CatOCR)
	cfg.Translate = normalizeProviders(cfg.Translate, CatTranslate)
	cfg.Dict = normalizeProviders(cfg.Dict, CatDict)
	cfg.TTS = normalizeProviders(cfg.TTS, CatTTS)
	return nil
}

// Redacted returns a deep copy of cfg with all API keys, secrets, cookies, and
// embedded URL credentials replaced by RedactedPlaceholder, suitable for safe
// export or support diagnostics.
func Redacted(cfg Config) Config {
	out := cloneConfig(cfg)
	redactProviders(out.OCR)
	redactProviders(out.Translate)
	redactProviders(out.Dict)
	redactProviders(out.TTS)
	out.Proxy = redactURLSecrets(out.Proxy)
	out.UpdateURL = redactURLSecrets(out.UpdateURL)
	return out
}

func validateUpdateURL(raw string) error {
	u, err := url.Parse(raw)
	if err != nil || u.Host == "" {
		return errors.New("更新源需要是一个 http(s) 地址")
	}
	switch strings.ToLower(u.Scheme) {
	case "https":
		return nil
	case "http":
		if isLoopbackHost(u.Hostname()) {
			return nil
		}
		return errors.New("更新源地址无效")
	default:
		return errors.New("更新源需要是一个 http(s) 地址")
	}
}

func isLoopbackHost(host string) bool {
	host = strings.TrimSpace(strings.ToLower(host))
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}

func hasEntryShortcut(cfg Config) bool {
	for _, slot := range []string{SlotInput, SlotSelection} {
		for _, accel := range cfg.Shortcuts[slot] {
			if strings.TrimSpace(accel) != "" {
				return true
			}
		}
	}
	return false
}

func validAccel(accel string) bool {
	parts := strings.Split(accel, "+")
	if len(parts) < 2 {
		return false
	}
	// Handle accelerators whose key itself is "+" (e.g. "cmd++").
	if parts[len(parts)-1] == "" && len(parts) >= 3 && parts[len(parts)-2] == "" {
		parts = append(parts[:len(parts)-2], "+")
	}
	for _, p := range parts[:len(parts)-1] {
		switch p {
		case "ctrl", "alt", "option", "shift", "cmd", "command", "super", "win":
		default:
			return false
		}
	}
	return parts[len(parts)-1] != ""
}

func normalizeProviders(items []Provider, category Category) []Provider {
	out := cloneProviders(items)
	for i := range out {
		out[i].Category = category
		out[i].ID = strings.TrimSpace(out[i].ID)
		out[i].Kind = strings.TrimSpace(out[i].Kind)
		out[i].Label = strings.TrimSpace(out[i].Label)
		out[i].APIKey = strings.TrimSpace(out[i].APIKey)
		out[i].Secret = strings.TrimSpace(out[i].Secret)
		out[i].AppID = strings.TrimSpace(out[i].AppID)
		out[i].BaseURL = strings.TrimRight(strings.TrimSpace(out[i].BaseURL), "/")
		out[i].Model = strings.TrimSpace(out[i].Model)
		out[i].Prompt = strings.TrimSpace(out[i].Prompt)
	}
	return out
}

func redactProviders(items []Provider) {
	for i := range items {
		if items[i].APIKey != "" {
			items[i].APIKey = RedactedPlaceholder
		}
		if items[i].Secret != "" {
			items[i].Secret = RedactedPlaceholder
		}
		if items[i].BaseURL != "" {
			items[i].BaseURL = redactURLSecrets(items[i].BaseURL)
		}
		for k, v := range items[i].Extra {
			if v != "" && isSecretExtraKey(k) {
				items[i].Extra[k] = RedactedPlaceholder
			}
		}
	}
}

func isSecretExtraKey(key string) bool {
	k := strings.ToLower(strings.TrimSpace(key))
	if k == FieldCookie || k == FieldAPIKey || k == FieldSecret {
		return true
	}
	for _, token := range []string{"secret", "token", "apikey", "api_key", "password", "passwd", "cookie", "auth"} {
		if strings.Contains(k, token) {
			return true
		}
	}
	return false
}

func redactURLSecrets(raw string) string {
	trimmed := strings.TrimSpace(raw)
	if trimmed == "" {
		return raw
	}
	u, err := url.Parse(trimmed)
	if err != nil {
		return raw
	}
	changed := false
	if u.User != nil {
		u.User = url.User(RedactedPlaceholder)
		changed = true
	}
	if q := u.Query(); len(q) > 0 {
		for k := range q {
			if isSecretQueryKey(k) {
				q.Set(k, RedactedPlaceholder)
				changed = true
			}
		}
		if changed {
			u.RawQuery = q.Encode()
		}
	}
	if !changed {
		return raw
	}
	return u.String()
}

func isSecretQueryKey(key string) bool {
	k := strings.ToLower(strings.TrimSpace(key))
	switch k {
	case "key", "apikey", "api_key", "access_token", "token", "secret", "client_secret", "auth", "auth_key", "password":
		return true
	}
	return strings.Contains(k, "secret") || strings.Contains(k, "token") || strings.Contains(k, "key")
}
