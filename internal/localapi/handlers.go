package localapi

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"

	"transdict/internal/dict"
	"transdict/internal/langs"
	"transdict/internal/ocr"
	"transdict/internal/query"
	"transdict/internal/selection"
	"transdict/internal/settings"
)

// TranslationRequest mirrors Easydict's /translate and /streamTranslate body.
type TranslationRequest struct {
	Text                 string   `json:"text"`
	SourceLanguage       *string  `json:"sourceLanguage"`
	TargetLanguage       string   `json:"targetLanguage"`
	ServiceType          string   `json:"serviceType"`
	AppleDictionaryNames []string `json:"appleDictionaryNames"`
	QueryType            uint     `json:"queryType"`
}

// TranslationResponse mirrors Easydict's /translate JSON response.
type TranslationResponse struct {
	TranslatedText  string           `json:"translatedText"`
	SourceLanguage  string           `json:"sourceLanguage"`
	HTMLStrings     []string         `json:"HTMLStrings,omitempty"`
	DictionaryEntry *DictionaryEntry `json:"dictionaryEntry,omitempty"`
}

// StreamChunk is one SSE event payload emitted by POST /streamTranslate.
type StreamChunk struct {
	Delta           string           `json:"delta,omitempty"`
	TranslatedText  string           `json:"translatedText,omitempty"`
	SourceLanguage  string           `json:"sourceLanguage,omitempty"`
	Done            bool             `json:"done,omitempty"`
	Error           string           `json:"error,omitempty"`
	DictionaryEntry *DictionaryEntry `json:"dictionaryEntry,omitempty"`
}

// OCRRequest mirrors Easydict's /ocr request payload.
type OCRRequest struct {
	ImageData      []byte  `json:"imageData"`
	SourceLanguage *string `json:"sourceLanguage"`
}

// OCRResponse mirrors Easydict's /ocr JSON response.
type OCRResponse struct {
	OCRText        string `json:"ocrText"`
	SourceLanguage string `json:"sourceLanguage"`
}

// DetectRequest mirrors Easydict's /detect request payload.
type DetectRequest struct {
	Text string `json:"text"`
}

// DetectResponse mirrors Easydict's /detect JSON response.
type DetectResponse struct {
	SourceLanguage string `json:"sourceLanguage"`
}

// SelectedTextResponse mirrors Easydict's /selectedText JSON response.
type SelectedTextResponse struct {
	SelectedText *string `json:"selectedText,omitempty"`
}

func (s *Server) config() settings.Config {
	if s.deps.Store == nil {
		return settings.Default()
	}
	return s.deps.Store.Get()
}

func (s *Server) handleHello(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	_, _ = w.Write([]byte("Hello, Welcome to Transdict server!"))
}

func (s *Server) handleTranslate(w http.ResponseWriter, r *http.Request) {
	var req TranslationRequest
	if !decodeJSON(w, r, &req, maxHTTPBody) {
		return
	}
	text := strings.TrimSpace(req.Text)
	if text == "" {
		writeHTTPError(w, http.StatusBadRequest, errors.New("text 不能为空"))
		return
	}
	cfg := s.config()
	kind, category, ok := ServiceKind(cfg, req.ServiceType)
	if !ok {
		writeHTTPError(w, http.StatusBadRequest, fmt.Errorf("不支持的服务：%s", req.ServiceType))
		return
	}
	if s.deps.Engine == nil {
		writeHTTPError(w, http.StatusServiceUnavailable, errors.New("没有可用的翻译服务"))
		return
	}
	src, dst := resolveLangs(cfg, req)
	res := s.deps.Engine.Run(r.Context(), buildQueryRequest(category, kind, text, src, dst))
	if res == nil {
		writeHTTPError(w, http.StatusBadGateway, errors.New("没有可用的翻译服务"))
		return
	}

	if category == settings.CatDict {
		answer := dictionaryText(res.Dict)
		entry := DictionaryEntryFrom(res.Dict)
		if answer == "" && entry == nil {
			writeHTTPError(w, http.StatusBadGateway, firstDictError(res.Dict))
			return
		}
		writeJSON(w, http.StatusOK, TranslationResponse{
			TranslatedText:  answer,
			SourceLanguage:  sourceLanguageOf(cfg, res, text, src),
			DictionaryEntry: entry,
		})
		return
	}
	if len(res.Translate) == 0 {
		writeHTTPError(w, http.StatusBadGateway, errors.New("没有可用的翻译服务"))
		return
	}
	tr := res.Translate[0]
	if tr.Error != "" {
		writeHTTPError(w, http.StatusBadGateway, errors.New(tr.Error))
		return
	}
	writeJSON(w, http.StatusOK, TranslationResponse{
		TranslatedText: tr.Text,
		SourceLanguage: sourceLanguageOf(cfg, res, text, src),
	})
}

func (s *Server) handleStreamTranslate(w http.ResponseWriter, r *http.Request) {
	var req TranslationRequest
	if !decodeJSON(w, r, &req, maxHTTPBody) {
		return
	}
	text := strings.TrimSpace(req.Text)
	if text == "" {
		writeHTTPError(w, http.StatusBadRequest, errors.New("text 不能为空"))
		return
	}
	cfg := s.config()
	kind, category, ok := ServiceKind(cfg, req.ServiceType)
	if !ok {
		writeHTTPError(w, http.StatusBadRequest, fmt.Errorf("不支持的服务：%s", req.ServiceType))
		return
	}
	if s.deps.Engine == nil {
		writeHTTPError(w, http.StatusServiceUnavailable, errors.New("没有可用的翻译服务"))
		return
	}

	flusher, canFlush := w.(http.Flusher)
	src, dst := resolveLangs(cfg, req)
	qreq := buildQueryRequest(category, kind, text, src, dst)

	var (
		writeMu sync.Mutex
		started bool
		emitted string
	)
	startSSE := func() {
		if started {
			return
		}
		started = true
		w.Header().Set("Content-Type", "text/event-stream; charset=utf-8")
		w.Header().Set("Cache-Control", "no-cache")
		w.Header().Set("Connection", "keep-alive")
		w.Header().Set("X-Accel-Buffering", "no")
		w.WriteHeader(http.StatusOK)
	}
	writeChunk := func(chunk StreamChunk) {
		startSSE()
		data, err := json.Marshal(chunk)
		if err != nil {
			return
		}
		_, _ = fmt.Fprintf(w, "data: %s\n\n", data)
		if canFlush {
			flusher.Flush()
		}
	}

	res := s.deps.Engine.RunPartial(r.Context(), qreq, func(partial *query.Response) {
		if partial == nil || len(partial.Translate) == 0 {
			return
		}
		cur := partial.Translate[0].Text
		if cur == "" {
			return
		}
		writeMu.Lock()
		defer writeMu.Unlock()
		if cur == emitted {
			return
		}
		delta := cur
		if strings.HasPrefix(cur, emitted) {
			delta = cur[len(emitted):]
		}
		emitted = cur
		writeChunk(StreamChunk{
			Delta:          delta,
			TranslatedText: cur,
			SourceLanguage: sourceLanguageOf(cfg, partial, text, src),
		})
	})

	writeMu.Lock()
	defer writeMu.Unlock()

	if res == nil {
		if !started {
			writeHTTPError(w, http.StatusBadGateway, errors.New("没有可用的翻译服务"))
			return
		}
		writeChunk(StreamChunk{Error: "没有可用的翻译服务", Done: true})
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
		if canFlush {
			flusher.Flush()
		}
		return
	}

	if category == settings.CatDict {
		answer := dictionaryText(res.Dict)
		entry := DictionaryEntryFrom(res.Dict)
		if answer == "" && entry == nil {
			err := firstDictError(res.Dict)
			if !started {
				writeHTTPError(w, http.StatusBadGateway, err)
				return
			}
			writeChunk(StreamChunk{Error: err.Error(), Done: true})
			_, _ = io.WriteString(w, "data: [DONE]\n\n")
			if canFlush {
				flusher.Flush()
			}
			return
		}
		writeChunk(StreamChunk{
			Delta:           answer,
			TranslatedText:  answer,
			SourceLanguage:  sourceLanguageOf(cfg, res, text, src),
			DictionaryEntry: entry,
			Done:            true,
		})
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
		if canFlush {
			flusher.Flush()
		}
		return
	}

	if len(res.Translate) == 0 {
		err := errors.New("没有可用的翻译服务")
		if !started {
			writeHTTPError(w, http.StatusBadGateway, err)
			return
		}
		writeChunk(StreamChunk{Error: err.Error(), Done: true})
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
		if canFlush {
			flusher.Flush()
		}
		return
	}
	tr := res.Translate[0]
	if tr.Error != "" {
		if !started {
			writeHTTPError(w, http.StatusBadGateway, errors.New(tr.Error))
			return
		}
		writeChunk(StreamChunk{Error: tr.Error, Done: true})
		_, _ = io.WriteString(w, "data: [DONE]\n\n")
		if canFlush {
			flusher.Flush()
		}
		return
	}

	tail := ""
	if tr.Text != emitted {
		if strings.HasPrefix(tr.Text, emitted) {
			tail = tr.Text[len(emitted):]
		} else {
			tail = tr.Text
		}
	}
	writeChunk(StreamChunk{
		Delta:          tail,
		TranslatedText: tr.Text,
		SourceLanguage: sourceLanguageOf(cfg, res, text, src),
		Done:           true,
	})
	_, _ = io.WriteString(w, "data: [DONE]\n\n")
	if canFlush {
		flusher.Flush()
	}
}

func (s *Server) handleOCR(w http.ResponseWriter, r *http.Request) {
	var req OCRRequest
	if !decodeJSON(w, r, &req, maxOCRBody) {
		return
	}
	if len(req.ImageData) == 0 {
		writeHTTPError(w, http.StatusBadRequest, errors.New("imageData 不能为空"))
		return
	}
	if s.deps.Engine == nil {
		writeHTTPError(w, http.StatusServiceUnavailable, errors.New("没有可用的翻译服务"))
		return
	}
	src := ""
	if req.SourceLanguage != nil {
		src = strings.TrimSpace(*req.SourceLanguage)
	}
	cfg := s.config()
	q := query.Request{
		Context:    settings.ContextScreenshot,
		Mode:       "http",
		Image:      req.ImageData,
		SourceLang: src,
	}
	out := s.deps.Engine.OCRStage(r.Context(), cfg, q)
	text := query.OCRText(cfg, out)
	if text == "" {
		writeHTTPError(w, http.StatusBadGateway, ocrFailure(out))
		return
	}
	writeJSON(w, http.StatusOK, OCRResponse{
		OCRText:        text,
		SourceLanguage: sourceLanguageOfText(cfg, text, src),
	})
}

func (s *Server) handleDetect(w http.ResponseWriter, r *http.Request) {
	var req DetectRequest
	if !decodeJSON(w, r, &req, maxHTTPBody) {
		return
	}
	if strings.TrimSpace(req.Text) == "" {
		writeHTTPError(w, http.StatusBadRequest, errors.New("text 不能为空"))
		return
	}
	writeJSON(w, http.StatusOK, DetectResponse{SourceLanguage: detectLanguage(s.config(), req.Text)})
}

func (s *Server) handleSelectedText(w http.ResponseWriter, _ *http.Request) {
	grab := s.deps.GrabSelection
	if grab == nil {
		grab = func() (string, error) { return selection.Grab(s.deps.Pasteboard) }
	}
	text, err := grab()
	if err != nil {
		if errors.Is(err, selection.ErrNothingSelected) || errors.Is(err, selection.ErrTimeout) {
			writeJSON(w, http.StatusOK, SelectedTextResponse{})
			return
		}
		writeHTTPError(w, http.StatusInternalServerError, err)
		return
	}
	writeJSON(w, http.StatusOK, SelectedTextResponse{SelectedText: &text})
}

func resolveLangs(cfg settings.Config, req TranslationRequest) (src, dst string) {
	if req.SourceLanguage != nil {
		src = strings.TrimSpace(*req.SourceLanguage)
	}
	dst = strings.TrimSpace(req.TargetLanguage)
	if dst == "" {
		dst = cfg.TargetLang
	}
	return src, dst
}

func buildQueryRequest(category, kind, text, src, dst string) query.Request {
	contextName := settings.ContextTranslation
	if category == settings.CatDict {
		contextName = settings.ContextODict
	}
	return query.Request{
		Context:        contextName,
		Mode:           "http",
		Text:           text,
		SourceLang:     src,
		TargetLang:     dst,
		Service:        kind,
		DictionaryOnly: category == settings.CatDict,
	}
}

type serviceAlias struct {
	kind     string
	category string
}

var serviceAliases = map[string]serviceAlias{
	"appledictionary":     {kind: "apple", category: settings.CatDict},
	"appledict":           {kind: "apple", category: settings.CatDict},
	"apple":               {kind: "apple", category: settings.CatTranslate},
	"appletranslate":      {kind: "apple", category: settings.CatTranslate},
	"microsoft":           {kind: "bing"},
	"microsofttranslator": {kind: "bing"},
	"youdaotranslate":     {kind: "youdao"},
	"chatgpt":             {kind: "openai"},
}

// ServiceKind resolves an Easydict-compatible serviceType name to a configured
// provider kind and category.
func ServiceKind(cfg settings.Config, name string) (kind, category string, ok bool) {
	want := strings.ToLower(strings.TrimSpace(name))
	only := ""
	if alias, found := serviceAliases[want]; found {
		want, only = alias.kind, alias.category
	}
	if want == "" {
		return "", "", false
	}
	categories := []string{settings.CatTranslate, settings.CatDict}
	if only != "" {
		categories = []string{only}
	}
	for _, cat := range categories {
		for _, p := range cfg.List(cat) {
			if strings.ToLower(p.Kind) == want ||
				strings.ToLower(p.Label) == want ||
				strings.ToLower(p.ID) == want {
				return p.Kind, cat, true
			}
		}
	}
	return "", "", false
}

func detectLanguage(cfg settings.Config, text string) string {
	if langs.DetectClassical(text, cfg.ClassicalMinLength) {
		return langs.Classical
	}
	return langs.DetectWithHints(text, cfg.FirstLang, cfg.SecondLang)
}

func sourceLanguageOf(cfg settings.Config, res *query.Response, text, src string) string {
	if res != nil && res.Detected != "" {
		return res.Detected
	}
	return sourceLanguageOfText(cfg, text, src)
}

func sourceLanguageOfText(cfg settings.Config, text, src string) string {
	if src != "" && src != langs.Auto {
		return src
	}
	return detectLanguage(cfg, text)
}

func firstDictError(results []dict.Result) error {
	for _, r := range results {
		if r.Error != "" {
			return errors.New(r.Error)
		}
	}
	return errors.New("没有可用的词典服务")
}

func dictionaryText(results []dict.Result) string {
	for _, r := range results {
		if r.Error != "" {
			continue
		}
		for _, e := range r.Entries {
			if text := e.Plain(); text != "" {
				return text
			}
		}
	}
	return ""
}

func ocrFailure(outcomes []ocr.Outcome) error {
	for _, o := range outcomes {
		if o.Error != "" {
			return errors.New(o.Error)
		}
	}
	return errors.New("OCR 结果为空。⚠️ 请手动选择识别语言再次尝试。")
}

func decodeJSON(w http.ResponseWriter, r *http.Request, v any, limit int64) bool {
	r.Body = http.MaxBytesReader(w, r.Body, limit)
	if err := json.NewDecoder(io.LimitReader(r.Body, limit+1)).Decode(v); err != nil {
		writeHTTPError(w, http.StatusBadRequest, err)
		return false
	}
	return true
}

func writeJSON(w http.ResponseWriter, code int, v any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(v)
}

func writeHTTPError(w http.ResponseWriter, code int, err error) {
	writeJSON(w, code, map[string]string{"error": err.Error()})
}
