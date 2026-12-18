package query

import (
	"context"
	"net/url"
	"strings"
	"sync"
	"time"

	"transdict/internal/dict"
	"transdict/internal/langs"
	"transdict/internal/netp"
	"transdict/internal/ocr"
	"transdict/internal/settings"
	"transdict/internal/translate"
)

// Run executes a whole request. It never returns nil: a failure is data the
// panel shows.
func (e *Engine) Run(ctx context.Context, req Request) *Response {
	return e.run(ctx, req, nil)
}

// RunPartial is Run with a progress callback: when a request carries an image,
// the response built from OCR is handed over before the translation and
// dictionary stages start, and completed dictionary / streaming translator
// updates are pushed incrementally until the final response returns.
func (e *Engine) RunPartial(ctx context.Context, req Request, onText func(*Response)) *Response {
	return e.run(ctx, req, onText)
}

func (e *Engine) run(ctx context.Context, req Request, onText func(*Response)) *Response {
	start := time.Now()
	cfg := e.cfg.Get()
	req = withLangs(req, cfg)

	res := &Response{
		ID:         newID(),
		Context:    req.Context,
		Mode:       req.Mode,
		TargetLang: req.TargetLang,
		ImageURL:   DataURL(req.Image),
	}
	if req.SourceLang != "" && req.SourceLang != langs.Auto {
		res.SourceLang = req.SourceLang
	}

	if len(req.Image) > 0 {
		res.OCR = e.OCRStage(ctx, cfg, req)
		res.SourceText = OCRText(cfg, res.OCR)
	} else {
		res.SourceText = strings.TrimSpace(req.Text)
	}
	if res.SourceText == "" {
		// An image that asked nothing of any engine is a settings question, and
		// annotate has the configuration to say so; the empty-result line would
		// blame the picture for work the app never did. A recognized nothing is
		// answered with EasyDict's guidance: the usual fix is picking the
		// recognition language by hand.
		if res.Error == "" && len(req.Image) == 0 {
			res.Error = "未识别到文字"
		} else if res.Error == "" && len(res.OCR) > 0 {
			res.Error = "OCR 结果为空。⚠️ 请手动选择识别语言再次尝试。"
		}
		res.ElapsedMs = time.Since(start).Milliseconds()
		return res
	}
	// A recognized link is its own answer: EasyDict returns early with the URL
	// in the box, highlighted and clickable, instead of translating it into
	// gibberish. Only OCR does this — a URL typed into the box is still the
	// user's question.
	if len(req.Image) > 0 && WholeURL(res.SourceText) {
		res.ElapsedMs = time.Since(start).Milliseconds()
		return res
	}
	// Easydict answers 中文 typed into a 中文 target with 英文, not by echoing the
	// input. Detection has to wait until OCR has produced the text, hence this
	// point rather than withLangs.
	detected := detectedText(cfg, res.SourceText)
	if req.TargetLang == langs.Auto || req.SourceLang == langs.Auto {
		if better, ok := e.optimizeDetection(ctx, cfg, res.SourceText); ok {
			detected = better
			res.Detected = better
		}
	}
	if req.TargetLang == langs.Auto {
		// 自动选择 is resolved from the text: the pair the app is for is
		// Chinese↔English, and everything else answers in Chinese.
		req.TargetLang = autoTargetDetected(cfg, detected)
		res.TargetLang = req.TargetLang
	} else if flip := samePairTargetDetected(cfg, detected, req.SourceLang, req.TargetLang); flip != "" {
		req.TargetLang = flip
		res.TargetLang = flip
	}

	if onText != nil && len(req.Image) > 0 {
		partial := *res
		partial.Partial = true
		partial.Translate = nil
		partial.Dict = nil
		partial.ElapsedMs = time.Since(start).Milliseconds()
		onText(&partial)
	}

	if len(req.Image) > 0 && !cfg.AutoQueryOCR {
		// 图片 OCR 后自动查询 off: recognition is the whole answer in the panel,
		// and 全部重新查询 turns it into a translation when the user is ready.
		res.ElapsedMs = time.Since(start).Milliseconds()
		return res
	}

	e.runTextStages(ctx, cfg, req, res, start, onText)
	res.ElapsedMs = time.Since(start).Milliseconds()
	return res
}

// runTextStages runs the dictionary and translation stages concurrently and
// shares a serialized partialState so whichever finishes first (including fast
// local dictionaries) is reflected immediately in partial snapshots.
func (e *Engine) runTextStages(ctx context.Context, cfg settings.Config, req Request,
	res *Response, start time.Time, onPart func(*Response)) {
	runTranslate := !req.DictionaryOnly && declares(req.Context, settings.CatTranslate)
	// A sentence is not a headword: 有道 answers one with 网络释义 for the whole
	// sentence and Apple with 未收录, which reads as three failures under a
	// translation that was already right. 仅词典 skips the gate because there the
	// dictionary is exactly what was asked for.
	runDict := declares(req.Context, settings.CatDict) && (req.DictionaryOnly || headword(res.SourceText))

	var prepared []preparedTranslator
	if runTranslate {
		prepared = prepareTranslators(cfg, req, res.SourceText)
	}
	ps := newPartialState(prepared, start, onPart)

	var (
		trOut   []translate.Result
		dictOut []dict.Result
		stages  sync.WaitGroup
	)
	if runTranslate {
		stages.Add(1)
		go func() {
			defer stages.Done()
			trOut = e.translatePrepared(ctx, cfg, req, res, prepared, ps)
		}()
	}
	if runDict {
		stages.Add(1)
		go func() {
			defer stages.Done()
			dictOut = e.dictStage(ctx, cfg, req, res)
			ps.setDict(res, dictOut)
		}()
	}
	stages.Wait()

	res.Translate = trOut
	res.Dict = dictOut
	for i := range trOut {
		if res.Detected == "" && trOut[i].Detected != "" {
			res.Detected = trOut[i].Detected
		}
	}
}

func (e *Engine) OCRStage(ctx context.Context, cfg settings.Config, req Request) []ocr.Outcome {
	providers := plan(cfg, req.Context, settings.CatOCR)
	out := make([]ocr.Outcome, len(providers))
	var wg sync.WaitGroup
	for i, p := range providers {
		wg.Add(1)
		go func(i int, p settings.Provider) {
			defer wg.Done()
			out[i] = e.recognize(ctx, p, req.Image, req.SourceLang)
		}(i, p)
	}
	wg.Wait()
	return withYoudaoFallback(ctx, cfg, out, req.Image)
}

// youdaoFallbackOCR is the keyless Youdao image call behind 有道 OCR 识别.
// A var so tests can answer the request without the network.
var youdaoFallbackOCR = ocr.YoudaoWebOCR

// withYoudaoFallback is Easydict's 有道 OCR 识别: when none of the configured
// services read a character, the picture gets one more try through Youdao's
// public endpoint. The outcome joins the others, so the OCR card still shows
// which service supplied the text — and when the fallback fails too, every
// provider's error stays visible.
func withYoudaoFallback(ctx context.Context, cfg settings.Config, out []ocr.Outcome, img []byte) []ocr.Outcome {
	if !cfg.EnableYoudaoOCR || len(img) == 0 || PickText(out) != "" {
		return out
	}
	stage, cancel := stageCtx(ctx, netp.Timeout(ocrTimeout))
	defer cancel()
	start := time.Now()
	blocks, err := youdaoFallbackOCR(stage, img)
	res := ocr.Outcome{Provider: "youdao-ocr", Label: "有道 OCR", Blocks: blocks,
		ElapsedMs: time.Since(start).Milliseconds()}
	if err != nil {
		res.Blocks = nil
		res.Error = netp.Reason(err)
	}
	return append(out, res)
}

// recognize builds and calls one OCR provider. Exported through RetryOCR so a
// single service can be re-run without spending money on the others again.
// sourceLang is a hint, not a constraint: 自动检测 leaves it empty so an engine
// that can detect languages runs its full model set.
func (e *Engine) recognize(ctx context.Context, p settings.Provider, img []byte, sourceLang string) ocr.Outcome {
	impl, err := ocr.New(p)
	if err != nil {
		return ocr.Outcome{Provider: p.ID, Label: p.Label, Error: err.Error()}
	}
	stage, cancel := stageCtx(ctx, netp.Timeout(ocrTimeout))
	defer cancel()
	stage = ocr.ContextWithLang(stage, sourceLang)
	return ocr.RunQuery(stage, p.ID, p.Label, impl, img)
}

func (e *Engine) dictStage(ctx context.Context, cfg settings.Config, req Request, res *Response) []dict.Result {
	providers := plan(cfg, req.Context, settings.CatDict)
	if req.Service != "" {
		providers = pickKind(cfg, settings.CatDict, req.Service)
	}
	out := make([]dict.Result, len(providers))
	var wg sync.WaitGroup
	for i, p := range providers {
		wg.Add(1)
		go func(i int, p settings.Provider) {
			defer wg.Done()
			out[i] = e.explain(ctx, p, res.SourceText, req.SourceLang, req.TargetLang)
		}(i, p)
	}
	wg.Wait()
	return out
}

func (e *Engine) explain(ctx context.Context, p settings.Provider, text, src, dst string) dict.Result {
	impl, err := dict.New(p)
	if err != nil {
		return dict.Result{Provider: p.ID, Label: p.Label, Error: err.Error()}
	}
	stage, cancel := stageCtx(ctx, netp.Timeout(textTimeout))
	defer cancel()
	r := dict.RunQuery(stage, p.ID, p.Label, impl, text, src, dst)
	if meta, ok := dict.Meta(p.Kind); ok {
		r.Site = meta.SiteURL(text, src, dst)
	}
	r.OpenURL = dictOpenURL(p.Kind, text)
	return r
}

// dictOpenURL is where a local dictionary looks a word up. Apple's dictionary
// registers dict://, which EasyDict uses for its 在苹果词典中打开 link; the web
// dictionaries already declare a page in Site.
func dictOpenURL(kind, text string) string {
	if kind != "apple" {
		return ""
	}
	return "dict://" + url.PathEscape(strings.TrimSpace(text))
}

// preparedTranslator pairs a configured provider with its already-constructed
// adapter so translateStage never calls translate.New twice per query.
type preparedTranslator struct {
	provider settings.Provider
	impl     translate.Provider
	initErr  error
}

func prepareTranslators(cfg settings.Config, req Request, sourceText string) []preparedTranslator {
	providers := plan(cfg, req.Context, settings.CatTranslate)
	if req.Service != "" {
		providers = pickKind(cfg, settings.CatTranslate, req.Service)
	}
	hasPrompt := strings.TrimSpace(req.Prompt) != ""
	prepared := make([]preparedTranslator, 0, len(providers))
	for _, p := range providers {
		impl, err := translate.New(p)
		if err == nil {
			// A service with no route for this pair is left out rather than
			// drawn as a red card.
			if checker, ok := impl.(translate.PairChecker); ok &&
				!checker.SupportsPair(req.SourceLang, req.TargetLang) {
				continue
			}
			// 翻译/句子分析/查单词 switches bound what an AI service answers on
			// normal queries; ad-hoc prompts (润色/总结) bypass the task gate.
			if !hasPrompt {
				if typer, ok := impl.(translate.QueryTyper); ok &&
					!typer.SupportsQuery(sourceText, req.SourceLang, req.TargetLang) {
					continue
				}
			}
		}
		prepared = append(prepared, preparedTranslator{provider: p, impl: impl, initErr: err})
	}
	return prepared
}

// partialState coordinates incremental partial snapshots between the
// dictionary and translation stages without races or out-of-order emissions.
type partialState struct {
	mu        sync.Mutex
	providers []settings.Provider
	out       []translate.Result
	done      []bool
	dict      []dict.Result
	dictDone  bool
	start     time.Time
	onPart    func(*Response)
}

func newPartialState(prepared []preparedTranslator, start time.Time, onPart func(*Response)) *partialState {
	providers := make([]settings.Provider, len(prepared))
	for i, pt := range prepared {
		providers[i] = pt.provider
	}
	return &partialState{
		providers: providers,
		out:       make([]translate.Result, len(prepared)),
		done:      make([]bool, len(prepared)),
		start:     start,
		onPart:    onPart,
	}
}

func (ps *partialState) allTranslatorsDoneLocked() bool {
	for _, d := range ps.done {
		if !d {
			return false
		}
	}
	return true
}

func (ps *partialState) setDict(res *Response, results []dict.Result) {
	ps.mu.Lock()
	defer ps.mu.Unlock()
	ps.dict = append([]dict.Result(nil), results...)
	ps.dictDone = true
	// If translators are still running, surface completed dictionary cards
	// immediately instead of blocking them behind slow LLMs.
	if ps.onPart != nil && len(results) > 0 && len(ps.providers) > 0 && !ps.allTranslatorsDoneLocked() {
		ps.onPart(ps.snapshotLocked(res))
	}
}

func (ps *partialState) snapshotLocked(res *Response) *Response {
	snap := translationSnapshot(res, ps.providers, ps.out, ps.done, ps.start)
	if ps.dictDone && len(ps.dict) > 0 {
		snap.Dict = append([]dict.Result(nil), ps.dict...)
	}
	return snap
}

func (e *Engine) translateStage(ctx context.Context, cfg settings.Config, req Request, res *Response,
	start time.Time, onPart func(*Response)) []translate.Result {
	prepared := prepareTranslators(cfg, req, res.SourceText)
	ps := newPartialState(prepared, start, onPart)
	return e.translatePrepared(ctx, cfg, req, res, prepared, ps)
}

func (e *Engine) translatePrepared(ctx context.Context, cfg settings.Config, req Request, res *Response,
	prepared []preparedTranslator, ps *partialState) []translate.Result {
	var wg sync.WaitGroup
	for i, pt := range prepared {
		wg.Add(1)
		go func(i int, pt preparedTranslator) {
			defer wg.Done()
			p := pt.provider
			// Each service gets its own cancel so 停止生成 can end one card
			// without cutting the answer the others are still producing.
			pctx, pcancel := context.WithCancel(ctx)
			defer pcancel()
			handle := &stopHandle{cancel: pcancel}
			e.armStop(req.Context, p.ID, handle)
			defer e.disarmStop(req.Context, p.ID, handle)

			var lastEmit time.Time
			// A streamed answer updates the card it will end up in, without
			// marking that service done: the progress line and 重试 state still
			// belong to a service that has not finished. Emitting is throttled
			// because SSE delivers tokens, and a snapshot per token would spend
			// the whole window redrawing.
			emit := func(partial string) {
				ps.mu.Lock()
				ps.out[i].Provider, ps.out[i].Label = p.ID, p.Label
				ps.out[i].Text = partial
				ps.out[i].ElapsedMs = time.Since(ps.start).Milliseconds()
				if ps.onPart != nil && time.Since(lastEmit) >= 80*time.Millisecond {
					lastEmit = time.Now()
					ps.onPart(ps.snapshotLocked(res))
				}
				ps.mu.Unlock()
			}
			r := e.renderPrepared(pctx, pt, res.SourceText, req, cfg.FirstLang, emit)
			// 停止生成 is not a failure: keep the words that already reached
			// the card and let the service end as if it had finished there.
			// The partial text lives in ps.out under the lock the emit path uses.
			if pctx.Err() == context.Canceled {
				ps.mu.Lock()
				r.Text = ps.out[i].Text
				ps.mu.Unlock()
				r.Error = ""
				r.ElapsedMs = time.Since(ps.start).Milliseconds()
			}
			finishAnswer(&r)
			ps.mu.Lock()
			ps.out[i] = r
			ps.done[i] = true
			// A slow service must not hold the others hostage: each answer is
			// sent as soon as it lands, in provider order so a card never moves.
			// The lock is held across the callback so an older snapshot cannot
			// arrive after a newer one.
			if ps.onPart != nil {
				ps.onPart(ps.snapshotLocked(res))
			}
			ps.mu.Unlock()
		}(i, pt)
	}
	wg.Wait()

	ps.mu.Lock()
	out := append([]translate.Result(nil), ps.out...)
	ps.mu.Unlock()
	return out
}

// finishAnswer classifies an empty translation. A service that replied with
// nothing is EasyDict's noResult warning — but only for one that cannot stream:
// a streamer that stayed silent is a fault, keeps the red mark and 重试. A
// transport failure is always a fault and keeps the button.
func finishAnswer(r *translate.Result) {
	if r.Text == "" && r.Error == "" {
		r.Error = "返回空译文"
	}
	r.Warning = r.Text == "" && !r.Stream && noResultError(r.Error)
}

func noResultError(msg string) bool {
	return strings.Contains(msg, "空译文") || strings.Contains(msg, "没有输出译文")
}

// translationSnapshot carries the answers that are already in, without mutating
// the base response. A partial response is replaced by the next one, so it must
// never be recorded as the final answer.
func translationSnapshot(res *Response, providers []settings.Provider, out []translate.Result, done []bool, start time.Time) *Response {
	snap := &Response{
		ID:         res.ID,
		Context:    res.Context,
		Mode:       res.Mode,
		SourceText: res.SourceText,
		Detected:   res.Detected,
		SourceLang: res.SourceLang,
		TargetLang: res.TargetLang,
		ImageURL:   res.ImageURL,
		OCR:        res.OCR,
		Error:      res.Error,
		ElapsedMs:  time.Since(start).Milliseconds(),
		Partial:    true,
	}
	for i := range out {
		if !done[i] {
			// A streamed answer is already readable, so its row keeps the text
			// instead of the loading dots. A service that has said nothing yet
			// still reserves its row so a later answer cannot push a visible card
			// down when an earlier-ordered service finishes.
			if strings.TrimSpace(out[i].Text) != "" {
				row := out[i]
				row.Streaming = true
				snap.Translate = append(snap.Translate, row)
				continue
			}
			row := translate.Result{
				Provider: providers[i].ID,
				Label:    providers[i].Label,
				Pending:  true,
			}
			// The model menu is part of the card from the first frame: a service
			// that is still thinking already has a chosen model.
			row.Model, row.Models = translate.ModelInfo(providers[i])
			snap.Translate = append(snap.Translate, row)
			continue
		}
		snap.Translate = append(snap.Translate, out[i])
		if snap.Detected == "" && out[i].Detected != "" {
			snap.Detected = out[i].Detected
		}
	}
	return snap
}

func (e *Engine) render(ctx context.Context, p settings.Provider, text string, req Request,
	firstLang string, onText func(string)) translate.Result {
	impl, err := translate.New(p)
	return e.renderPrepared(ctx, preparedTranslator{provider: p, impl: impl, initErr: err},
		text, req, firstLang, onText)
}

func (e *Engine) renderPrepared(ctx context.Context, pt preparedTranslator, text string, req Request,
	firstLang string, onText func(string)) translate.Result {
	p := pt.provider
	if pt.initErr != nil {
		return translate.Result{Provider: p.ID, Label: p.Label, Error: pt.initErr.Error()}
	}
	impl := pt.impl
	// A custom prompt may say ${{firstLanguage}}, which lives in the app config
	// rather than on the service row.
	if aware, ok := impl.(translate.FirstLanguage); ok {
		impl = aware.WithFirstLanguage(firstLang)
	}
	// Apply ad-hoc prompt override BEFORE invoking the provider so the service
	// runs once with the requested instruction rather than twice.
	if strings.TrimSpace(req.Prompt) != "" {
		if instructed, ok := impl.(translate.Promptable); ok {
			impl = instructed.WithPrompt(req.Prompt)
		}
	}
	stage, cancel := stageCtx(ctx, netp.Timeout(textTimeout))
	defer cancel()
	r := translate.RunQueryStream(stage, p.ID, p.Label, impl, text, req.SourceLang, req.TargetLang, onText)
	if meta, ok := translate.Meta(p.Kind); ok {
		r.Markdown = meta.Markdown
		r.Site = meta.SiteURL(text, autoName(req.SourceLang), req.TargetLang)
	}
	r.Model, r.Models = translate.ModelInfo(p)
	// 参见 👉 belongs to a refused key or a spent quota: EasyDict's promptURL
	// is the page that fixes exactly that, and no other failure has one.
	if r.Error != "" {
		base := p.BaseURL
		if base == "" {
			if meta, ok := translate.Meta(p.Kind); ok {
				base = meta.Default.BaseURL
			}
		}
		r.PromptTitle, r.PromptURL = translate.PromptFor(p.Kind, base, r.Error)
	}
	return r
}

// PickText prefers the outcome with the most recognized characters, which in
// practice means the vision model wins over classical OCR on dense screenshots.
func PickText(outcomes []ocr.Outcome) string {
	best := ""
	for _, o := range outcomes {
		if o.Error != "" {
			continue
		}
		if t := o.Text(); len([]rune(t)) > len([]rune(best)) {
			best = t
		}
	}
	return strings.TrimSpace(best)
}

// OCRText is the text a screenshot produced, after 启用 OCR 文本规范化 if it is
// on. The recogniser's own blocks stay untouched so the OCR section can still
// show what each service read.
func OCRText(cfg settings.Config, outcomes []ocr.Outcome) string {
	text := PickText(outcomes)
	if cfg.OCRTextNormalize {
		return ocr.NormalizeText(text)
	}
	return text
}
