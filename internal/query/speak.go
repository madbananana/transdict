package query

import (
	"context"
	"strings"
	"unicode"

	"transdict/internal/netp"
	"transdict/internal/settings"
	"transdict/internal/tts"
)

// Speak reads text aloud, walking the ready TTS providers in order until one
// produces audio. A voice that only pronounces dictionary entries, or whose
// upstream rotated away, must not mute a window that has another service
// configured; when every voice fails the first one's error is the one shown,
// because it is the one the user asked for.
func (e *Engine) Speak(text, lang string, slow bool) tts.Result {
	cfg := e.cfg.Get()
	providers := plan(cfg, settings.ContextMain, settings.CatTTS)
	providers = defaultVoice(providers, cfg.DefaultTTS)
	if cfg.PreferYoudaoWord {
		providers = preferYoudaoWord(providers, text, lang)
	}
	if len(providers) == 0 {
		return tts.Result{Error: "没有可用的朗读服务"}
	}
	ctx, cancel := stageCtx(context.Background(), netp.Timeout(textTimeout))
	defer cancel()

	var first *tts.Result
	for _, p := range providers {
		impl, err := tts.New(p)
		if err != nil {
			continue
		}
		res := tts.RunQuery(ctx, p.ID, p.Label, impl, text, lang, slow)
		if res.Error == "" {
			return res
		}
		if first == nil {
			r := res
			first = &r
		}
	}
	if first != nil {
		return *first
	}
	return tts.Result{Error: "没有可用的朗读服务"}
}

// defaultVoice is 默认 TTS 服务: the chosen provider is tried first, and the rest
// keep their configured order so a broken voice still falls back.
func defaultVoice(providers []settings.Provider, id string) []settings.Provider {
	if id == "" {
		return providers
	}
	out := make([]settings.Provider, 0, len(providers))
	for _, p := range providers {
		if p.ID == id {
			out = append(out, p)
		}
	}
	for _, p := range providers {
		if p.ID != id {
			out = append(out, p)
		}
	}
	return out
}

// preferYoudaoWord is 英语单词优先使用有道发音: 有道's dictionary recording reads a
// single English word better than a generic voice, so for that one case it goes
// first. A sentence, a CJK word or a missing 有道 service leaves the order alone.
func preferYoudaoWord(providers []settings.Provider, text, lang string) []settings.Provider {
	if !strings.HasPrefix(lang, "en") || !singleWord(text) {
		return providers
	}
	for i, p := range providers {
		if p.Kind != settings.ProviderKind("youdao") {
			continue
		}
		moved := make([]settings.Provider, 0, len(providers))
		moved = append(moved, p)
		moved = append(moved, providers[:i]...)
		moved = append(moved, providers[i+1:]...)
		return moved
	}
	return providers
}

func singleWord(text string) bool {
	text = strings.TrimSpace(text)
	if text == "" {
		return false
	}
	for _, r := range text {
		if unicode.IsSpace(r) || (!unicode.IsLetter(r) && r != '-' && r != '\'') {
			return false
		}
	}
	return true
}
