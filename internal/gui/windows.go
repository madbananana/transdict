package gui

import (
	"log"
	"time"

	"transdict/internal/history"
	"transdict/internal/l10n"
	"transdict/internal/query"
	"transdict/internal/settings"
)

func (s *Service) snapshot() *query.Response {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.last == nil {
		return nil
	}
	r := *s.last
	r.OCR = append(r.OCR[:0:0], s.last.OCR...)
	r.Translate = append(r.Translate[:0:0], s.last.Translate...)
	r.Dict = append(r.Dict[:0:0], s.last.Dict...)
	return &r
}

// emitPartial shows the recognized text or streaming chunk before the
// translation services finish. It skips history, auto-copy and s.last on
// purpose: the final emit writes the record once, and a half-answer must never
// become the thing 重试 retries.
//
// When the main window is already visible, emitPartial emits the partial result
// quietly without calling present() — preventing a focus-stealing / AlwaysOnTop
// storm on every ~80ms SSE chunk.
func (s *Service) emitPartial(res *query.Response) {
	s.emitPartialWithPresent(res, true)
}

func (s *Service) emitPartialWithPresent(res *query.Response, allowPresent bool) {
	if res == nil {
		return
	}
	s.emitEvent(EventResult, localizedResponse(*res))
	if allowPresent && !s.mainWindowVisible() {
		s.present()
	}
}

// emit publishes a result and records it. Recording happens here rather than in
// the caller so a retry that replaces one service's outcome still lands once.
func (s *Service) emit(res *query.Response) {
	if res == nil {
		return
	}
	s.mu.Lock()
	s.last = res
	if len(res.OCR) > 0 {
		s.lastOCR = res
	}
	s.mu.Unlock()

	s.emitEvent(EventResult, localizedResponse(*res))
	s.record(res)
	s.saveNotebook(res)
	// OCR text first: when 自动复制译文 is also on, the translation is the fresher
	// write and EasyDict has the same order — recognize, copy, then translate.
	s.autoCopyOCR(res)
	s.autoCopy(res)

	s.present()
}

func (s *Service) record(res *query.Response) {
	if s.history == nil || s.cfg == nil || !wantsHistory(s.cfg.Get(), res) {
		return
	}
	if err := s.history.Put(entryOf(res)); err != nil {
		log.Printf("transdict: 记录历史失败: %v", err)
		return
	}
	s.command("history-changed")
}

// wantsHistory is the 记录查询历史 switch plus the two answers that never make
// a row. Off means the text never reaches the file, not that the list is
// cleaned afterwards. A progress update is not an answer: the services still
// running would be missing from the row, and the last partial to arrive would
// overwrite the finished one under the same id.
func wantsHistory(cfg settings.Config, res *query.Response) bool {
	return cfg.SaveHistory && res != nil && res.SourceText != "" && !res.Partial
}

// entryOf turns one answer into the list row. Target is the first translation
// the panel shows, not the last service to answer: a history row that quoted a
// fallback translator would disagree with the card the user just read.
func entryOf(res *query.Response) history.Entry {
	entry := history.Entry{
		ID:         res.ID,
		Kind:       res.Mode,
		Context:    res.Context,
		Source:     res.SourceText,
		Detected:   res.Detected,
		TargetLang: res.TargetLang,
		CreatedAt:  nowUnix(),
		ElapsedMs:  res.ElapsedMs,
	}
	for _, t := range res.Translate {
		if t.Error == "" && t.Text != "" {
			if entry.Target == "" {
				entry.Target = t.Text
			}
			entry.Services = append(entry.Services, t.Label)
		}
	}
	for _, d := range res.Dict {
		if d.Error == "" {
			entry.Services = append(entry.Services, d.Label)
		}
	}
	return entry
}

// autoCopyOCR is 自动复制 OCR 文本: when a screenshot answer recognizes text, the
// recognized text goes on the pasteboard so it can be pasted while the panel is
// still open. 静音 OCR is not here because copying is its whole job, and a
// partial emit is not an answer yet.
func (s *Service) autoCopyOCR(res *query.Response) {
	if s.cfg == nil || s.wails == nil {
		return
	}
	text := ocrCopyText(s.cfg.Get(), res)
	if text == "" {
		return
	}
	if !s.wails.Clipboard.SetText(text) {
		log.Print("transdict: 自动复制 OCR 文本失败")
	}
}

func ocrCopyText(cfg settings.Config, res *query.Response) string {
	if res == nil || res.Partial || !cfg.AutoCopyOCR || res.Context != settings.ContextScreenshot {
		return ""
	}
	return res.SourceText
}

// autoCopy is the 自动复制译文 switch: the first usable translation goes to the
// pasteboard the moment a result lands. Two contexts are left alone because they
// already own the clipboard — 静音 OCR puts the recognized text there and 翻译替换
// pastes the answer into the app being edited — and a third write would only
// race them.
func (s *Service) autoCopy(res *query.Response) {
	if res == nil || s.cfg == nil || s.wails == nil || !s.cfg.Get().AutoCopy {
		return
	}
	switch res.Context {
	case settings.ContextSilentOCR, settings.ContextReplace:
		return
	}
	answer := query.FirstTranslation(res)
	if answer == "" {
		return
	}
	if !s.wails.Clipboard.SetText(answer) {
		log.Print("transdict: 自动复制失败")
	}
}

// fail shows a stage failure in the panel instead of only the log: the shortcut
// often fires while the window is hidden, and a bare log line would look like
// the keypress did nothing at all.
func (s *Service) fail(err error) {
	targetLang := ""
	if s.cfg != nil {
		targetLang = s.cfg.Get().TargetLang
	}
	s.emit(&query.Response{Context: settings.ContextMain,
		TargetLang: targetLang, Error: err.Error()})
}

// command tells an already-open window to switch views. The hotkey handlers run
// in Go, so the only way to focus the input tab is to ask the webview for it.
func (s *Service) command(name string) {
	s.emitEvent(EventCommand, name)
}

// The progress line is Go's own wording, so it is translated on the way out;
// a composed sentence with no entry simply stays Chinese.
func (s *Service) busy(context, text string) {
	s.emitEvent(EventBusy, Busy{Target: WindowMain, Text: l10n.T(text)})
}

func nowUnix() int64 { return time.Now().Unix() }
