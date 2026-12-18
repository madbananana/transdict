// Package query turns one user intent — a selection, a screenshot, a typed
// sentence — into the results of every service that context selected. It knows
// nothing about windows or Wails, which is what makes the same pipeline usable
// from a hotkey, the tray, a URL scheme or a test.
package query

import (
	"context"
	"net/url"
	"strings"
	"sync"
	"time"

	"transdict/internal/dict"
	"transdict/internal/ocr"
	"transdict/internal/settings"
	"transdict/internal/translate"
)

// Built-in waits for one service. A screenshot legitimately takes longer than a
// sentence, so the stages differ; 服务超时 replaces both, because the same
// number has to bound each provider's own HTTP client too — otherwise the
// smaller of the two silently wins.
const (
	ocrTimeout  = 2 * time.Minute
	textTimeout = 3 * time.Minute
)

// Request is one query. Text and Image are alternatives: an image goes through
// OCR first, then follows the same path as a typed query.
type Request struct {
	Context    string `json:"context"`
	Mode       string `json:"mode"`
	Text       string `json:"text"`
	SourceLang string `json:"sourceLang"`
	TargetLang string `json:"targetLang"`
	// Prompt overrides the service's own instruction, which is how 润色 and
	// 总结 reuse the AI providers without a separate pipeline.
	Prompt string `json:"prompt,omitempty"`
	// DictionaryOnly keeps a word lookup from firing every translator, matching
	// Easydict's 词典模式.
	DictionaryOnly bool `json:"dictionaryOnly,omitempty"`
	// Service names one provider kind to run alone, which is how the local HTTP
	// API answers an explicit serviceType. It bypasses the window selection:
	// the caller asked for Google, not for whatever this window runs.
	Service string `json:"service,omitempty"`
	// Replaceable records that the query came from a live selection in an
	// editable field, so a result card may offer 替换 (EasyDict's
	// showReplaceButton). It is decided where the selection is read, because by
	// the time the answer lands the field may no longer be focused.
	Replaceable bool `json:"replaceable,omitempty"`

	Image []byte `json:"-"`
}

// Response is what every service returned, not only the winner, so the UI can
// show failures side by side with successes.
type Response struct {
	ID         string `json:"id"`
	Context    string `json:"context"`
	Mode       string `json:"mode"`
	SourceText string `json:"sourceText"`
	Detected   string `json:"detected"`
	// SourceLang is the language the answer was read as, when the query named
	// one — a picker choice or a 识别为 correction. Empty means the services
	// detected it, and 重试 may detect again.
	SourceLang string `json:"sourceLang,omitempty"`
	TargetLang string `json:"targetLang"`
	ImageURL   string `json:"cropDataURL,omitempty"`

	OCR       []ocr.Outcome      `json:"ocr,omitempty"`
	Dict      []dict.Result      `json:"dict,omitempty"`
	Translate []translate.Result `json:"translate,omitempty"`

	ElapsedMs int64  `json:"elapsedMs"`
	Error     string `json:"error,omitempty"`

	// Replaceable lets every result card offer 替换: clicking it puts that card's
	// answer back over the selection the query was made from.
	Replaceable bool `json:"replaceable,omitempty"`

	// Partial marks a first sketch sent as soon as the text exists — for a
	// screenshot, right after OCR. The translations arrive in the final
	// response; a partial one keeps the progress line and must not be recorded,
	// auto-copied or read aloud.
	Partial bool `json:"partial,omitempty"`

	// Skipped names the services the context asked for but could not run, so the
	// panel can point at a setting instead of leaving an empty column. It is a
	// list rather than a sentence because the words around the names differ per
	// language, and only the UI knows which language it is drawing.
	Skipped []string `json:"skipped,omitempty"`
}

// Engine reads configuration on every run, so a settings change takes effect on
// the next query rather than requiring a restart.
type Engine struct {
	cfg *settings.Store
	// stops holds the cancel of every service still streaming, keyed by the
	// window and the service id. 停止生成 cancels one card; the rest of the
	// query keeps answering, as EasyDict's stop button does.
	stops sync.Map // string -> *stopHandle
}

// stopHandle makes the registry entry comparable so a finished run cannot
// remove the handle a retried run has already stored under the same key.
type stopHandle struct{ cancel context.CancelFunc }

func stopKey(context, provider string) string { return context + "\x00" + provider }

// StopTranslate cancels the streaming answer of one service in one window. It
// reports whether that service was still streaming: a card that already landed
// has nothing left to stop.
func (e *Engine) StopTranslate(context, provider string) bool {
	h, ok := e.stops.Load(stopKey(context, provider))
	if !ok {
		return false
	}
	h.(*stopHandle).cancel()
	return true
}

func (e *Engine) armStop(context, provider string, handle *stopHandle) {
	e.stops.Store(stopKey(context, provider), handle)
}

func (e *Engine) disarmStop(context, provider string, handle *stopHandle) {
	e.stops.CompareAndDelete(stopKey(context, provider), handle)
}

func New(cfg *settings.Store) *Engine { return &Engine{cfg: cfg} }

func (e *Engine) Config() settings.Config { return e.cfg.Get() }

// WholeURL reports whether the text is nothing but one web link, which is
// EasyDict's isURL check on recognized text: a scheme is required, so
// "example.com" typed by hand is still a question.
func WholeURL(text string) bool {
	u, err := url.Parse(strings.TrimSpace(text))
	if err != nil {
		return false
	}
	return (u.Scheme == "http" || u.Scheme == "https") && u.Host != ""
}

// FirstTranslation is what 翻译并替换 types back into the source field: the
// earliest service that answered, in the order the panel shows them.
func FirstTranslation(res *Response) string {
	if res == nil {
		return ""
	}
	for _, t := range res.Translate {
		if t.Error == "" && strings.TrimSpace(t.Text) != "" {
			return t.Text
		}
	}
	return ""
}

// autoName is how a service URL says "guess the language": an empty sl= parameter
// is a broken link, not a guess, so the word the site itself uses goes in.
func autoName(code string) string {
	if strings.TrimSpace(code) == "" {
		return "auto"
	}
	return code
}

func stageCtx(parent context.Context, timeout time.Duration) (context.Context, context.CancelFunc) {
	if parent == nil {
		parent = context.Background()
	}
	return context.WithTimeout(parent, timeout)
}
