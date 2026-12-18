package translate

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"

	"transdict/internal/netp"
	"transdict/internal/settings"
)

// Ollama runs models locally, so there is no key and no quota: /api/chat
// answers as soon as the model is loaded, which is why the client timeout is
// long — a cold first load of a large model is slow but not an error.
type ollama struct {
	BaseURL  string
	Model    string
	Prompt   string
	override bool

	httpc   *http.Client
	streamc *http.Client
}

var (
	ollamaDefaultBaseURL = "http://localhost:11434"
	ollamaDefaultModel   = "qwen2.5:7b"
)

func init() {
	Register(settings.ServiceType{
		Kind: "ollama", Name: "Ollama（本地模型）",
		Note: "免密钥本地推理；先执行 ollama pull 拉取所选模型",
		Free: true, Multi: true, Markdown: true, Prompt: true,
		FetchModels: true, FetchLocalModels: true,
		Fields: []settings.Field{
			{Key: settings.FieldBaseURL, Label: "服务地址", Placeholder: ollamaDefaultBaseURL},
			{Key: settings.FieldModel, Label: "模型", Placeholder: ollamaDefaultModel},
			{Key: settings.FieldSupportedModels, Label: "支持的模型", Placeholder: ollamaDefaultModel, Advanced: true},
			{Key: settings.FieldPrompt, Label: "附加指令", Text: true, Advanced: true},
		},
		Models:  []string{ollamaDefaultModel},
		Default: settings.Provider{BaseURL: ollamaDefaultBaseURL, Model: ollamaDefaultModel},
	}, func(p settings.Provider) (Provider, error) {
		return newOllama(p.BaseURL, p.Model, p.Prompt), nil
	})
}

func newOllama(baseURL, model, prompt string) *ollama {
	if baseURL == "" {
		baseURL = ollamaDefaultBaseURL
	}
	if model == "" {
		model = ollamaDefaultModel
	}
	return &ollama{
		BaseURL: strings.TrimRight(baseURL, "/"),
		Model:   model,
		Prompt:  prompt,
		httpc:   netp.Client(120 * time.Second),
		streamc: netp.StreamClient(),
	}
}

func (o *ollama) Label() string { return "Ollama · " + o.Model }

// WithPrompt replaces the default translation system prompt for one call.
func (o *ollama) WithPrompt(prompt string) Provider {
	clone := *o
	clone.Prompt = prompt
	clone.override = true
	return &clone
}

func (o *ollama) systemPrompt(targetLang string) string {
	if o.override && strings.TrimSpace(o.Prompt) != "" {
		return strings.TrimSpace(o.Prompt)
	}
	sb := strings.Builder{}
	sb.WriteString("把下面的文本翻译成")
	sb.WriteString(LanguageName(targetLang))
	sb.WriteString("。逐行翻译，行数与原文保持一致，保留其中的数字、代码与专有名词。" +
		"不要解释，不要把结果包进代码块，只输出译文。")
	if strings.TrimSpace(o.Prompt) != "" {
		sb.WriteString("\n附加要求：" + o.Prompt)
	}
	return sb.String()
}

func (o *ollama) buildRequest(ctx context.Context, text, targetLang string, stream bool) (*http.Request, error) {
	body, err := json.Marshal(map[string]any{
		"model":  o.Model,
		"stream": stream,
		"options": map[string]any{
			"temperature": 0.2,
		},
		"messages": []map[string]string{
			{"role": "system", "content": o.systemPrompt(targetLang)},
			{"role": "user", "content": text},
		},
	})
	if err != nil {
		return nil, err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, o.BaseURL+"/api/chat",
		bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	return req, nil
}

func (o *ollama) Translate(ctx context.Context, text, sourceLang, targetLang string) (string, string, error) {
	req, err := o.buildRequest(ctx, text, targetLang, false)
	if err != nil {
		return "", "", err
	}
	resp, err := o.httpc.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	if err != nil {
		return "", "", err
	}

	// Ollama reports "model not found" as a 404 with a plain {"error":...},
	// so the status is examined before the success payload is decoded.
	if resp.StatusCode != http.StatusOK {
		return "", "", ollamaHTTPError(resp.StatusCode, raw)
	}
	return o.parseReply(raw)
}

// TranslateStream streams Ollama's NDJSON /api/chat response token by token.
func (o *ollama) TranslateStream(ctx context.Context, text, sourceLang, targetLang string,
	onText func(string)) (string, string, error) {
	req, err := o.buildRequest(ctx, text, targetLang, true)
	if err != nil {
		return "", "", err
	}
	client := o.streamc
	if client == nil {
		client = netp.StreamClient()
	}
	resp, err := client.Do(req)
	if err != nil {
		return "", "", err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		raw, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<16))
		return "", "", ollamaHTTPError(resp.StatusCode, raw)
	}

	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 64<<10), 1<<20)
	var answer strings.Builder
	var doneReason string

	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if line == "" {
			continue
		}
		var chunk struct {
			Message struct {
				Content json.RawMessage `json:"content"`
			} `json:"message"`
			Done       bool   `json:"done"`
			DoneReason string `json:"done_reason"`
			Error      string `json:"error"`
		}
		if err := json.Unmarshal([]byte(line), &chunk); err != nil {
			return "", "", fmt.Errorf("Ollama 响应解析失败: %s", truncate(line))
		}
		if chunk.Error != "" {
			return "", "", fmt.Errorf("Ollama: %s", ollamaErrText(chunk.Error, []byte(line)))
		}
		if len(chunk.Message.Content) > 0 {
			piece, err := contentText(chunk.Message.Content)
			if err != nil {
				return "", "", err
			}
			if piece != "" {
				answer.WriteString(piece)
				if onText != nil {
					onText(answer.String())
				}
			}
		}
		if chunk.Done {
			doneReason = chunk.DoneReason
			break
		}
	}
	if err := scanner.Err(); err != nil {
		return "", "", err
	}
	out := strings.TrimSpace(answer.String())
	if out == "" {
		return "", "", fmt.Errorf("Ollama 返回空译文，本地模型 %s 可能不支持该任务", o.Model)
	}
	if doneReason == "length" {
		return out, "", fmt.Errorf("Ollama 译文因达到长度上限被截断（num_predict 太小）")
	}
	return out, "", nil
}

func (o *ollama) parseReply(raw []byte) (string, string, error) {
	var payload struct {
		Message struct {
			Content json.RawMessage `json:"content"`
		} `json:"message"`
		Done       bool   `json:"done"`
		DoneReason string `json:"done_reason"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		return "", "", fmt.Errorf("Ollama 响应解析失败: %s", truncate(string(raw)))
	}
	out, err := contentText(payload.Message.Content)
	if err != nil {
		return "", "", err
	}
	out = strings.TrimSpace(out)
	if out == "" {
		return "", "", fmt.Errorf("Ollama 返回空译文，本地模型 %s 可能不支持该任务", o.Model)
	}
	if payload.DoneReason == "length" {
		return out, "", fmt.Errorf("Ollama 译文因达到长度上限被截断（num_predict 太小）")
	}
	return out, "", nil
}

func ollamaHTTPError(status int, raw []byte) error {
	var errOnly struct {
		Error string `json:"error"`
	}
	_ = json.Unmarshal(raw, &errOnly)
	return fmt.Errorf("Ollama HTTP %d: %s", status, ollamaErrText(errOnly.Error, raw))
}

func ollamaErrText(msg string, raw []byte) string {
	if msg != "" {
		if strings.Contains(msg, "not found") {
			return msg + "（请先 ollama pull）"
		}
		return msg
	}
	return truncate(string(raw))
}

// ListModels reads the models the local daemon has pulled, which is EasyDict's
// 获取本地模型: the catalog lives on this machine, not at a vendor.
func (o *ollama) ListModels(ctx context.Context) ([]string, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, o.BaseURL+"/api/tags", nil)
	if err != nil {
		return nil, err
	}
	resp, err := o.httpc.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("获取模型列表 HTTP %d: %s", resp.StatusCode, truncate(string(raw)))
	}
	var body struct {
		Models []struct {
			Name  string `json:"name"`
			Model string `json:"model"`
		} `json:"models"`
	}
	if err := json.Unmarshal(raw, &body); err != nil {
		return nil, errors.New("模型列表格式不符合预期")
	}
	models := make([]string, 0, len(body.Models))
	for _, m := range body.Models {
		name := strings.TrimSpace(m.Name)
		if name == "" {
			name = strings.TrimSpace(m.Model)
		}
		if name != "" {
			models = append(models, name)
		}
	}
	return models, nil
}
