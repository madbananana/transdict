package translate

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"transdict/internal/netp"
	"transdict/internal/settings"
)

// Gemini talks to Google's generateContent / streamGenerateContent endpoints.
// The API key travels in the x-goog-api-key header rather than a URL query
// parameter so network errors and logs can never leak credentials.
type gemini struct {
	BaseURL  string
	APIKey   string
	Model    string
	Prompt   string
	override bool

	httpc   *http.Client
	streamc *http.Client
}

// Defaults are vars so a test can repoint the adapter at an httptest server
// without touching a settings.Provider, and so a future Google version bump is
// a one-line change.
var (
	geminiDefaultBaseURL = "https://generativelanguage.googleapis.com"
	geminiDefaultModel   = "gemini-2.0-flash"
	geminiAPIVersion     = "v1beta"
)

func init() {
	Register(settings.ServiceType{
		Kind: "gemini", Name: "Google Gemini",
		Note:     "generateContent 接口；个人密钥有免费额度",
		Multi:    true,
		Markdown: true,
		Prompt:   true,
		Fields: []settings.Field{
			{Key: settings.FieldAPIKey, Label: "API Key", Secret: true, Required: true},
			{Key: settings.FieldBaseURL, Label: "接口地址", Placeholder: geminiDefaultBaseURL, Advanced: true},
			{Key: settings.FieldModel, Label: "模型", Placeholder: geminiDefaultModel},
			{Key: settings.FieldSupportedModels, Label: "支持的模型", Placeholder: "gemini-2.0-flash, gemini-2.5-pro", Advanced: true},
			{Key: settings.FieldPrompt, Label: "附加指令", Text: true, Advanced: true},
		},
		Models:  []string{"gemini-2.0-flash", "gemini-2.5-pro"},
		Default: settings.Provider{BaseURL: geminiDefaultBaseURL, Model: geminiDefaultModel},
	}, func(p settings.Provider) (Provider, error) {
		return newGemini(p.BaseURL, p.APIKey, p.Model, p.Prompt), nil
	})
}

func newGemini(baseURL, apiKey, model, prompt string) *gemini {
	if baseURL == "" {
		baseURL = geminiDefaultBaseURL
	}
	if model == "" {
		model = geminiDefaultModel
	}
	return &gemini{
		BaseURL: strings.TrimRight(baseURL, "/"),
		APIKey:  apiKey,
		Model:   model,
		Prompt:  prompt,
		httpc:   netp.Client(120 * time.Second),
		streamc: netp.StreamClient(),
	}
}

func (g *gemini) Label() string { return "Gemini · " + g.Model }

// WithPrompt carries the ad-hoc 润色/总结 instruction for a single call,
// replacing the default translation system prompt instead of prepending it.
func (g *gemini) WithPrompt(prompt string) Provider {
	clone := *g
	clone.Prompt = prompt
	clone.override = true
	return &clone
}

func (g *gemini) systemPrompt(targetLang string) string {
	if g.override && strings.TrimSpace(g.Prompt) != "" {
		return strings.TrimSpace(g.Prompt)
	}
	sb := strings.Builder{}
	sb.WriteString("你是资深译者。把用户给出的文本翻译成")
	sb.WriteString(LanguageName(targetLang))
	sb.WriteString("，输出行数必须与原文一一对应，不要合并或拆行；" +
		"数字、代码、专有名词和标点格式保持原样。只输出译文，不要解释，不要包在代码块里。")
	if strings.TrimSpace(g.Prompt) != "" {
		sb.WriteString("\n补充要求：" + g.Prompt)
	}
	return sb.String()
}

// endpoint puts the escaped model id in the path without leaking APIKey into
// the query string.
func (g *gemini) endpoint() string {
	return fmt.Sprintf("%s/%s/models/%s:generateContent",
		g.BaseURL, geminiAPIVersion, url.PathEscape(g.Model))
}

func (g *gemini) streamEndpoint() string {
	return fmt.Sprintf("%s/%s/models/%s:streamGenerateContent?alt=sse",
		g.BaseURL, geminiAPIVersion, url.PathEscape(g.Model))
}

func (g *gemini) buildRequest(ctx context.Context, endpoint, text, targetLang string) (*http.Request, error) {
	body, err := json.Marshal(map[string]any{
		"systemInstruction": map[string]any{
			"parts": []map[string]string{{"text": g.systemPrompt(targetLang)}},
		},
		"contents": []map[string]any{
			{"role": "user", "parts": []map[string]string{{"text": text}}},
		},
		"generationConfig": map[string]any{
			"temperature":      0.2,
			"maxOutputTokens":  8192,
			"responseMimeType": "text/plain",
			"candidateCount":   1,
		},
	})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	if g.APIKey != "" {
		req.Header.Set("x-goog-api-key", g.APIKey)
	}
	return req, nil
}

func (g *gemini) Translate(ctx context.Context, text, sourceLang, targetLang string) (string, string, error) {
	req, err := g.buildRequest(ctx, g.endpoint(), text, targetLang)
	if err != nil {
		return "", "", err
	}
	resp, err := g.httpc.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return "", "", err
	}
	if resp.StatusCode != http.StatusOK {
		return "", "", geminiHTTPError(resp.StatusCode, raw)
	}
	return parseGeminiPayload(raw)
}

// TranslateStream streams tokens from streamGenerateContent?alt=sse and falls
// back cleanly when a proxy replies with a single JSON document instead of SSE.
func (g *gemini) TranslateStream(ctx context.Context, text, sourceLang, targetLang string,
	onText func(string)) (string, string, error) {
	req, err := g.buildRequest(ctx, g.streamEndpoint(), text, targetLang)
	if err != nil {
		return "", "", err
	}
	client := g.streamc
	if client == nil {
		client = netp.StreamClient()
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()

	if !strings.Contains(resp.Header.Get("Content-Type"), "text/event-stream") {
		raw, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
		if err != nil {
			return "", "", err
		}
		if resp.StatusCode != http.StatusOK {
			return "", "", geminiHTTPError(resp.StatusCode, raw)
		}
		out, detected, err := parseGeminiPayload(raw)
		if out != "" && onText != nil {
			onText(out)
		}
		return out, detected, err
	}
	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<16))
		return "", "", geminiHTTPError(resp.StatusCode, raw)
	}

	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 64<<10), 1<<20)
	var answer strings.Builder
	var lastFinish, lastBlock, promptBlock string

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		data := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if data == "" || data == "[DONE]" {
			continue
		}
		var chunk geminiPayload
		if err := json.Unmarshal([]byte(data), &chunk); err != nil {
			continue
		}
		if chunk.Error.Message != "" {
			return "", "", fmt.Errorf("Gemini: %s", geminiErrText(chunk.Error, []byte(data)))
		}
		if chunk.PromptFeedback.BlockReason != "" {
			promptBlock = chunk.PromptFeedback.BlockReason
		}
		if len(chunk.Candidates) == 0 {
			continue
		}
		cand := chunk.Candidates[0]
		if cand.BlockReason != "" {
			lastBlock = cand.BlockReason
		}
		if cand.FinishReason != "" {
			lastFinish = cand.FinishReason
		}
		piece, err := contentText(cand.Content.Parts)
		if err != nil || piece == "" {
			continue
		}
		answer.WriteString(piece)
		if onText != nil {
			onText(answer.String())
		}
	}
	if err := scanner.Err(); err != nil {
		return "", "", err
	}
	if promptBlock != "" {
		return "", "", fmt.Errorf("Gemini 拒绝了这段文本（%s）", promptBlock)
	}
	if lastBlock != "" {
		return "", "", fmt.Errorf("Gemini 结果被安全策略拦截（%s）", lastBlock)
	}
	out := strings.TrimSpace(answer.String())
	if out == "" {
		return "", "", fmt.Errorf("Gemini 未给出译文（finishReason=%s）", geminiFinish(lastFinish))
	}
	if lastFinish == "MAX_TOKENS" {
		return out, "", fmt.Errorf("Gemini 译文因长度上限被截断，请换用更大 maxOutputTokens 的模型或缩短原文")
	}
	if lastFinish != "" && lastFinish != "STOP" {
		return out, "", fmt.Errorf("Gemini 译文不完整（finishReason=%s）", lastFinish)
	}
	return out, "", nil
}

type geminiPayload struct {
	Candidates []struct {
		Content struct {
			Parts json.RawMessage `json:"parts"`
		} `json:"content"`
		FinishReason string `json:"finishReason"`
		BlockReason  string `json:"blockReason"`
	} `json:"candidates"`
	PromptFeedback struct {
		BlockReason string `json:"blockReason"`
	} `json:"promptFeedback"`
	Error geminiErrBody `json:"error"`
}

func parseGeminiPayload(raw []byte) (string, string, error) {
	var payload geminiPayload
	if err := json.Unmarshal(raw, &payload); err != nil {
		return "", "", fmt.Errorf("Gemini 响应解析失败: %s", truncate(string(raw)))
	}
	if payload.PromptFeedback.BlockReason != "" {
		return "", "", fmt.Errorf("Gemini 拒绝了这段文本（%s）", payload.PromptFeedback.BlockReason)
	}
	if len(payload.Candidates) == 0 {
		return "", "", fmt.Errorf("Gemini 返回空结果: %s", truncate(string(raw)))
	}

	cand := payload.Candidates[0]
	if cand.BlockReason != "" {
		return "", "", fmt.Errorf("Gemini 结果被安全策略拦截（%s）", cand.BlockReason)
	}
	out, err := contentText(cand.Content.Parts)
	if err != nil {
		return "", "", err
	}
	out = strings.TrimSpace(out)
	if out == "" {
		return "", "", fmt.Errorf("Gemini 未给出译文（finishReason=%s）", geminiFinish(cand.FinishReason))
	}
	// A length cut-off usually means the layout was clipped mid-sentence, which
	// screenshot translation cannot recover from, so surface it.
	if cand.FinishReason == "MAX_TOKENS" {
		return out, "", fmt.Errorf("Gemini 译文因长度上限被截断，请换用更大 maxOutputTokens 的模型或缩短原文")
	}
	if cand.FinishReason != "" && cand.FinishReason != "STOP" {
		return out, "", fmt.Errorf("Gemini 译文不完整（finishReason=%s）", cand.FinishReason)
	}
	return out, "", nil
}

func geminiHTTPError(status int, raw []byte) error {
	var errOnly struct {
		Error geminiErrBody `json:"error"`
	}
	_ = json.Unmarshal(raw, &errOnly)
	return fmt.Errorf("Gemini HTTP %d: %s", status, geminiErrText(errOnly.Error, raw))
}

// geminiErrBody is the error envelope Google returns for a rejected call.
type geminiErrBody struct {
	Code    int    `json:"code"`
	Message string `json:"message"`
	Status  string `json:"status"`
}

func geminiErrText(e geminiErrBody, raw []byte) string {
	if e.Message != "" {
		if e.Status != "" {
			return e.Status + ": " + e.Message
		}
		return e.Message
	}
	return truncate(string(raw))
}

func geminiFinish(r string) string {
	if r == "" {
		return "unknown"
	}
	return r
}
