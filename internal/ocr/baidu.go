package ocr

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"transdict/internal/netp"
	"transdict/internal/settings"
)

// baidu implements 通用文字识别（高精度版）.
// APIKey carries the API Key and Secret carries the Secret Key.
type baidu struct {
	APIKey string
	Secret string
	httpc  *http.Client
}

// Package-level endpoints so tests can point at httptest servers.
var (
	baiduTokenEndpoint = "https://aip.baidubce.com/oauth/2.0/token"
	baiduOCREndpoint   = "https://aip.baidubce.com/rest/2.0/ocr/v1/accurate_basic"
)

// Package-level token cache shared across per-query provider instances.
type baiduTokenEntry struct {
	token   string
	expires time.Time
}

var (
	baiduTokenMu sync.Mutex
	baiduTokens  = map[string]baiduTokenEntry{}
)

func init() {
	Register(settings.ServiceType{
		Kind: "baidu", Name: "百度通用文字识别", Note: "开放平台「通用文字识别（高精度版）」应用",
		Fields: []settings.Field{
			{Key: settings.FieldAPIKey, Label: "API Key", Secret: true, Required: true},
			{Key: settings.FieldSecret, Label: "Secret Key", Secret: true, Required: true},
		},
	}, func(p settings.Provider) (Provider, error) {
		return &baidu{APIKey: p.APIKey, Secret: p.Secret, httpc: netp.Client(30 * time.Second)}, nil
	})
}

func (b *baidu) Label() string { return "百度 OCR" }

func (b *baidu) cacheKey() string {
	return baiduTokenEndpoint + "\x00" + b.APIKey + "\x00" + b.Secret
}

func (b *baidu) invalidateToken() {
	baiduTokenMu.Lock()
	delete(baiduTokens, b.cacheKey())
	baiduTokenMu.Unlock()
}

func (b *baidu) accessToken(ctx context.Context) (string, error) {
	key := b.cacheKey()
	baiduTokenMu.Lock()
	if cached, ok := baiduTokens[key]; ok && cached.token != "" && time.Until(cached.expires) > time.Minute {
		baiduTokenMu.Unlock()
		return cached.token, nil
	}
	baiduTokenMu.Unlock()

	q := url.Values{}
	q.Set("grant_type", "client_credentials")
	q.Set("client_id", b.APIKey)
	q.Set("client_secret", b.Secret)

	req, err := http.NewRequestWithContext(ctx, http.MethodPost,
		baiduTokenEndpoint, strings.NewReader(q.Encode()))
	if err != nil {
		return "", err
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := b.httpc.Do(req)
	if err != nil {
		return "", errors.New(netp.Reason(err))
	}
	defer resp.Body.Close()

	raw, err := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if err != nil {
		return "", err
	}
	var payload struct {
		AccessToken string `json:"access_token"`
		ExpiresIn   int64  `json:"expires_in"`
		Error       string `json:"error_description"`
	}
	if err := json.Unmarshal(raw, &payload); err != nil {
		if resp.StatusCode != http.StatusOK {
			return "", fmt.Errorf("百度鉴权 HTTP %d: %s", resp.StatusCode, snippet(raw))
		}
		return "", err
	}
	if resp.StatusCode != http.StatusOK || payload.AccessToken == "" {
		msg := payload.Error
		if msg == "" {
			msg = snippet(raw)
		}
		return "", fmt.Errorf("百度鉴权失败: %s", msg)
	}
	ttl := time.Duration(payload.ExpiresIn) * time.Second
	if ttl <= 0 {
		ttl = 24 * time.Hour
	}
	baiduTokenMu.Lock()
	baiduTokens[key] = baiduTokenEntry{
		token:   payload.AccessToken,
		expires: time.Now().Add(ttl),
	}
	baiduTokenMu.Unlock()
	return payload.AccessToken, nil
}

// baiduLangType maps a canonical BCP-47 source hint onto Baidu OCR's
// language_type parameter; empty or Chinese falls back to CHN_ENG.
func baiduLangType(code string) string {
	code = strings.ToLower(strings.TrimSpace(code))
	if code == "" || code == "auto" {
		return "CHN_ENG"
	}
	if base, _, ok := strings.Cut(code, "-"); ok {
		if base == "zh" {
			return "CHN_ENG"
		}
		code = base
	}
	switch code {
	case "zh":
		return "CHN_ENG"
	case "en":
		return "ENG"
	case "ja":
		return "JAP"
	case "ko":
		return "KOR"
	case "fr":
		return "FRE"
	case "es":
		return "SPA"
	case "pt":
		return "POR"
	case "de":
		return "GER"
	case "it":
		return "ITA"
	case "ru":
		return "RUS"
	default:
		return "CHN_ENG"
	}
}

func (b *baidu) Recognize(ctx context.Context, png []byte) ([]Block, error) {
	langType := baiduLangType(LangFromContext(ctx))
	for attempt := 0; attempt < 2; attempt++ {
		token, err := b.accessToken(ctx)
		if err != nil {
			return nil, err
		}
		blocks, retry, err := b.recognizeWithToken(ctx, png, langType, token)
		if !retry {
			return blocks, err
		}
		b.invalidateToken()
	}
	return nil, fmt.Errorf("百度 OCR 鉴权令牌已失效: %s", b.Label())
}

func (b *baidu) recognizeWithToken(ctx context.Context, png []byte, langType, token string) ([]Block, bool, error) {
	form := url.Values{}
	form.Set("image", base64.StdEncoding.EncodeToString(png))
	form.Set("language_type", langType)

	endpoint := baiduOCREndpoint + "?access_token=" + url.QueryEscape(token)
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint,
		strings.NewReader(form.Encode()))
	if err != nil {
		return nil, false, errors.New(netp.RedactError(err.Error()))
	}
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")

	resp, err := b.httpc.Do(req)
	if err != nil {
		return nil, false, errors.New(netp.Reason(err))
	}
	defer resp.Body.Close()

	body, err := io.ReadAll(io.LimitReader(resp.Body, 4<<20))
	if err != nil {
		return nil, false, err
	}
	if resp.StatusCode != http.StatusOK {
		return nil, false, fmt.Errorf("百度 OCR HTTP %d: %s", resp.StatusCode, snippet(body))
	}

	var payload struct {
		WordsResult []struct {
			Words string `json:"words"`
		} `json:"words_result"`
		ErrorCode json.RawMessage `json:"error_code"`
		ErrorMsg  string          `json:"error_msg"`
	}
	if err := json.Unmarshal(body, &payload); err != nil {
		return nil, false, fmt.Errorf("百度 OCR 响应解析失败: %s", snippet(body))
	}
	errCode := strings.Trim(strings.TrimSpace(string(payload.ErrorCode)), `"`)
	if errCode != "" && errCode != "0" && errCode != "null" {
		// 110: Access token invalid or no longer valid; 111: Access token expired.
		if errCode == "110" || errCode == "111" {
			return nil, true, nil
		}
		return nil, false, fmt.Errorf("百度 OCR %s: %s", errCode, payload.ErrorMsg)
	}

	blocks := make([]Block, 0, len(payload.WordsResult))
	for _, w := range payload.WordsResult {
		if t := strings.TrimSpace(w.Words); t != "" {
			blocks = append(blocks, Block{Text: t})
		}
	}
	return blocks, false, nil
}

func snippet(b []byte) string {
	s := strings.TrimSpace(string(b))
	if len(s) > 200 {
		return s[:200]
	}
	return s
}
