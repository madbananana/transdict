package query

import (
	"context"
	"strings"
	"sync"
	"time"

	"transdict/internal/dict"
	"transdict/internal/langs"
	"transdict/internal/ocr"
	"transdict/internal/settings"
	"transdict/internal/translate"
)

// RetryOCR runs one recognition service and rebuilds the rest of the response
// from the text it produced, so a retry never leaves a stale 译文 on screen.
func (e *Engine) RetryOCR(ctx context.Context, base *Response, providerID string, img []byte) *Response {
	return e.RetryOCRPartial(ctx, base, providerID, img, nil)
}

// RetryOCRPartial is RetryOCR with incremental partial updates for OCR,
// dictionary, and streaming translation stages.
func (e *Engine) RetryOCRPartial(ctx context.Context, base *Response, providerID string, img []byte,
	onPart func(*Response)) *Response {
	start := time.Now()
	cfg := e.cfg.Get()
	p, ok := find(cfg, providerID)
	if !ok {
		return note(base, "服务不存在")
	}
	res := cloneResponse(base)
	if res == nil {
		res = &Response{ID: newID(), Context: settings.ContextScreenshot, Mode: "screenshot"}
	}
	srcLang := firstNonEmpty(res.SourceLang, cfg.SourceLang, langs.Auto)
	outcome := e.recognize(ctx, p, img, srcLang)
	res.OCR = mergeOutcome(res.OCR, outcome)
	res.SourceText = OCRText(cfg, res.OCR)
	res.ImageURL = DataURL(img)
	res.Error = ""
	if res.SourceText == "" {
		res.ElapsedMs = time.Since(start).Milliseconds()
		return note(res, "OCR 结果为空。⚠️ 请手动选择识别语言再次尝试。")
	}

	req := withLangs(Request{
		Context:    res.Context,
		Mode:       res.Mode,
		Text:       res.SourceText,
		SourceLang: srcLang,
		TargetLang: firstNonEmpty(res.TargetLang, cfg.TargetLang),
	}, cfg)
	detected := detectedText(cfg, res.SourceText)
	if req.TargetLang == langs.Auto {
		req.TargetLang = autoTargetDetected(cfg, detected)
		res.TargetLang = req.TargetLang
	} else if flip := samePairTargetDetected(cfg, detected, req.SourceLang, req.TargetLang); flip != "" {
		req.TargetLang = flip
		res.TargetLang = flip
	} else {
		res.TargetLang = req.TargetLang
	}
	if req.SourceLang != "" && req.SourceLang != langs.Auto {
		res.SourceLang = req.SourceLang
	}

	if onPart != nil {
		partial := cloneResponse(res)
		partial.Partial = true
		partial.Translate = nil
		partial.Dict = nil
		partial.ElapsedMs = time.Since(start).Milliseconds()
		onPart(partial)
	}

	e.runTextStages(ctx, cfg, req, res, start, onPart)
	res.ElapsedMs = time.Since(start).Milliseconds()
	return res
}

// Retry re-runs one dictionary or translation service on the text already shown
// and replaces only that row of the response.
func (e *Engine) Retry(ctx context.Context, base *Response, providerID string) *Response {
	return e.RetryPartial(ctx, base, providerID, nil)
}

// RetryPartial is Retry with streaming progress updates and StopTranslate
// support for translation providers.
func (e *Engine) RetryPartial(ctx context.Context, base *Response, providerID string,
	onPart func(*Response)) *Response {
	start := time.Now()
	cfg := e.cfg.Get()
	res := cloneResponse(base)
	if res == nil || strings.TrimSpace(res.SourceText) == "" {
		return note(res, "没有可翻译的文本")
	}
	p, ok := find(cfg, providerID)
	if !ok {
		return note(res, "服务不存在")
	}
	srcLang := firstNonEmpty(res.SourceLang, cfg.SourceLang, langs.Auto)
	req := withLangs(Request{
		Context:    res.Context,
		Mode:       res.Mode,
		Text:       res.SourceText,
		SourceLang: srcLang,
		TargetLang: firstNonEmpty(res.TargetLang, cfg.TargetLang),
	}, cfg)
	if req.TargetLang == langs.Auto {
		req.TargetLang = autoTarget(cfg, res.SourceText)
		res.TargetLang = req.TargetLang
	} else {
		res.TargetLang = req.TargetLang
	}

	switch p.Category {
	case settings.CatDict:
		res.Dict = mergeDict(res.Dict, e.explain(ctx, p, res.SourceText, req.SourceLang, req.TargetLang))
	case settings.CatOCR:
		return note(res, "识别服务请使用重试识别")
	default:
		pctx, pcancel := context.WithCancel(ctx)
		defer pcancel()
		handle := &stopHandle{cancel: pcancel}
		e.armStop(res.Context, p.ID, handle)
		defer e.disarmStop(res.Context, p.ID, handle)

		var (
			mu       sync.Mutex
			partial  string
			lastEmit time.Time
		)
		var emit func(string)
		if onPart != nil {
			emit = func(text string) {
				mu.Lock()
				partial = text
				if time.Since(lastEmit) >= 80*time.Millisecond {
					lastEmit = time.Now()
					snap := cloneResponse(res)
					snap.Partial = true
					snap.ElapsedMs = time.Since(start).Milliseconds()
					row := translate.Result{
						Provider:  p.ID,
						Label:     p.Label,
						Text:      text,
						ElapsedMs: time.Since(start).Milliseconds(),
						Streaming: true,
					}
					row.Model, row.Models = translate.ModelInfo(p)
					snap.Translate = mergeTranslateRaw(snap.Translate, row)
					onPart(snap)
				}
				mu.Unlock()
			}
		}

		r := e.render(pctx, p, res.SourceText, req, cfg.FirstLang, emit)
		if pctx.Err() == context.Canceled {
			mu.Lock()
			r.Text = partial
			mu.Unlock()
			r.Error = ""
			r.ElapsedMs = time.Since(start).Milliseconds()
		}
		finishAnswer(&r)
		res.Translate = mergeTranslate(res.Translate, r)
	}
	res.ElapsedMs = time.Since(start).Milliseconds()
	return res
}

func cloneResponse(base *Response) *Response {
	if base == nil {
		return nil
	}
	out := *base
	out.OCR = append([]ocr.Outcome(nil), base.OCR...)
	out.Dict = append([]dict.Result(nil), base.Dict...)
	out.Translate = append([]translate.Result(nil), base.Translate...)
	out.Skipped = append([]string(nil), base.Skipped...)
	return &out
}

func mergeOutcome(list []ocr.Outcome, want ocr.Outcome) []ocr.Outcome {
	for i := range list {
		if list[i].Provider == want.Provider {
			list[i] = want
			return list
		}
	}
	return append(list, want)
}

func mergeDict(list []dict.Result, want dict.Result) []dict.Result {
	for i := range list {
		if list[i].Provider == want.Provider {
			list[i] = want
			return list
		}
	}
	return append(list, want)
}

func mergeTranslate(list []translate.Result, want translate.Result) []translate.Result {
	for i := range list {
		if list[i].Provider == want.Provider {
			if want.Text == "" && want.Error == "" {
				want.Error = "返回空译文"
			}
			list[i] = want
			return list
		}
	}
	return append(list, want)
}

func mergeTranslateRaw(list []translate.Result, want translate.Result) []translate.Result {
	for i := range list {
		if list[i].Provider == want.Provider {
			list[i] = want
			return list
		}
	}
	return append(list, want)
}

func note(res *Response, msg string) *Response {
	if res == nil {
		res = &Response{}
	}
	res.Error = msg
	return res
}

func firstNonEmpty(values ...string) string {
	for _, v := range values {
		if v != "" {
			return v
		}
	}
	return ""
}
