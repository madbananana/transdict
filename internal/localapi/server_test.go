package localapi

import (
	"bufio"
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"transdict/internal/dict"
	"transdict/internal/ocr"
	"transdict/internal/query"
	"transdict/internal/selection"
	"transdict/internal/settings"
	"transdict/internal/translate"
)

type fakeEngine struct {
	run        func(ctx context.Context, req query.Request) *query.Response
	runPartial func(ctx context.Context, req query.Request, onText func(*query.Response)) *query.Response
	ocrStage   func(ctx context.Context, cfg settings.Config, req query.Request) []ocr.Outcome
}

func (f *fakeEngine) Run(ctx context.Context, req query.Request) *query.Response {
	if f.run != nil {
		return f.run(ctx, req)
	}
	return &query.Response{}
}

func (f *fakeEngine) RunPartial(ctx context.Context, req query.Request, onText func(*query.Response)) *query.Response {
	if f.runPartial != nil {
		return f.runPartial(ctx, req, onText)
	}
	return f.Run(ctx, req)
}

func (f *fakeEngine) OCRStage(ctx context.Context, cfg settings.Config, req query.Request) []ocr.Outcome {
	if f.ocrStage != nil {
		return f.ocrStage(ctx, cfg, req)
	}
	return nil
}

func testStore(t *testing.T) *settings.Store {
	t.Helper()
	store, err := settings.NewStoreAt(filepath.Join(t.TempDir(), "config.json"))
	if err != nil {
		t.Fatalf("settings store: %v", err)
	}
	return store
}

func localReq(method, path, body string) *http.Request {
	var r io.Reader
	if body != "" {
		r = strings.NewReader(body)
	}
	req := httptest.NewRequest(method, "http://127.0.0.1:8080"+path, r)
	if method == http.MethodPost {
		req.Header.Set("Content-Type", "application/json")
	}
	return req
}

func TestSecurityMiddlewareBlocksDNSRebindingCSRFAndPlainTextPost(t *testing.T) {
	srv := New(Deps{Store: testStore(t), Engine: &fakeEngine{}})
	h := srv.Handler()

	t.Run("rejects non-loopback Host header (DNS rebinding)", func(t *testing.T) {
		for _, host := range []string{"evil.com", "evil.com:8080", "192.168.1.5:8080", ""} {
			rec := httptest.NewRecorder()
			req := localReq(http.MethodGet, "/", "")
			req.Host = host
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Errorf("Host=%q -> status %d, want 403", host, rec.Code)
			}
		}
	})

	t.Run("accepts loopback Host headers", func(t *testing.T) {
		for _, host := range []string{"127.0.0.1:8080", "127.0.0.1", "localhost:8080", "localhost", "[::1]:8080", "[::1]"} {
			rec := httptest.NewRecorder()
			req := localReq(http.MethodGet, "/", "")
			req.Host = host
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				t.Errorf("Host=%q -> status %d, want 200", host, rec.Code)
			}
		}
	})

	t.Run("rejects cross-origin Origin header", func(t *testing.T) {
		for _, origin := range []string{"https://evil.com", "http://attacker.local:3000", "null", "file://"} {
			rec := httptest.NewRecorder()
			req := localReq(http.MethodPost, "/detect", `{"text":"hello"}`)
			req.Header.Set("Origin", origin)
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusForbidden {
				t.Errorf("Origin=%q -> status %d, want 403", origin, rec.Code)
			}
		}
	})

	t.Run("accepts loopback Origin and empty Origin", func(t *testing.T) {
		for _, origin := range []string{"", "http://localhost:5173", "http://127.0.0.1:8080", "http://[::1]:3000"} {
			rec := httptest.NewRecorder()
			req := localReq(http.MethodPost, "/detect", `{"text":"hello"}`)
			if origin != "" {
				req.Header.Set("Origin", origin)
			}
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusOK {
				t.Errorf("Origin=%q -> status %d, want 200", origin, rec.Code)
			}
		}
	})

	t.Run("rejects Sec-Fetch-Site cross-site", func(t *testing.T) {
		rec := httptest.NewRecorder()
		req := localReq(http.MethodGet, "/selectedText", "")
		req.Header.Set("Sec-Fetch-Site", "cross-site")
		h.ServeHTTP(rec, req)
		if rec.Code != http.StatusForbidden {
			t.Errorf("Sec-Fetch-Site=cross-site -> status %d, want 403", rec.Code)
		}
	})

	t.Run("rejects non-JSON Content-Type on POST (simple-CORS CSRF)", func(t *testing.T) {
		for _, ct := range []string{"", "text/plain", "application/x-www-form-urlencoded", "multipart/form-data"} {
			rec := httptest.NewRecorder()
			req := localReq(http.MethodPost, "/translate", `{"text":"hello","serviceType":"Google"}`)
			req.Header.Set("Content-Type", ct)
			h.ServeHTTP(rec, req)
			if rec.Code != http.StatusUnsupportedMediaType {
				t.Errorf("Content-Type=%q -> status %d, want 415", ct, rec.Code)
			}
		}
	})
}

func TestEndpointsServeTranslateOCRDetectSelectedText(t *testing.T) {
	eng := &fakeEngine{
		run: func(_ context.Context, req query.Request) *query.Response {
			if req.DictionaryOnly {
				return &query.Response{
					Detected: "en",
					Dict: []dict.Result{{
						Entries: []dict.Entry{{
							Word:      "hello",
							Phonetics: []dict.Phonetic{{Lang: "en", Symbol: "həˈləʊ"}},
							Definitions: []dict.Definition{
								{Pos: "int.", Meanings: []string{"你好"}},
							},
						}},
					}},
				}
			}
			return &query.Response{
				Detected:  "en",
				Translate: []translate.Result{{Text: "你好世界"}},
			}
		},
		ocrStage: func(_ context.Context, _ settings.Config, _ query.Request) []ocr.Outcome {
			return []ocr.Outcome{{Blocks: []ocr.Block{{Text: "Recognized text"}}}}
		},
	}

	selected := "picked text"
	var selectedErr error
	srv := New(Deps{
		Store:  testStore(t),
		Engine: eng,
		GrabSelection: func() (string, error) {
			return selected, selectedErr
		},
	})
	h := srv.Handler()

	// GET / and 404
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, localReq(http.MethodGet, "/", ""))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "Transdict") {
		t.Fatalf("GET / = %d %q", rec.Code, rec.Body.String())
	}
	miss := httptest.NewRecorder()
	h.ServeHTTP(miss, localReq(http.MethodGet, "/unknown", ""))
	if miss.Code != http.StatusNotFound {
		t.Errorf("GET /unknown = %d, want 404", miss.Code)
	}

	// POST /translate (translator)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, localReq(http.MethodPost, "/translate", `{"text":"hello world","serviceType":"Google","targetLanguage":"zh-CN"}`))
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /translate = %d %s", rec.Code, rec.Body.String())
	}
	var trResp TranslationResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &trResp); err != nil {
		t.Fatal(err)
	}
	if trResp.TranslatedText != "你好世界" || trResp.SourceLanguage != "en" {
		t.Errorf("trResp = %+v", trResp)
	}

	// POST /translate (dictionary)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, localReq(http.MethodPost, "/translate", `{"text":"hello","serviceType":"有道词典","targetLanguage":"zh-CN"}`))
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /translate dict = %d %s", rec.Code, rec.Body.String())
	}
	var dictResp TranslationResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &dictResp); err != nil {
		t.Fatal(err)
	}
	if dictResp.DictionaryEntry == nil || len(dictResp.DictionaryEntry.Parts) != 1 {
		t.Errorf("dictResp = %+v", dictResp)
	}

	// POST /ocr
	imgB64 := base64.StdEncoding.EncodeToString([]byte("fake-png-bytes"))
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, localReq(http.MethodPost, "/ocr", `{"imageData":"`+imgB64+`"}`))
	if rec.Code != http.StatusOK {
		t.Fatalf("POST /ocr = %d %s", rec.Code, rec.Body.String())
	}
	var ocrResp OCRResponse
	if err := json.Unmarshal(rec.Body.Bytes(), &ocrResp); err != nil {
		t.Fatal(err)
	}
	if ocrResp.OCRText != "Recognized text" {
		t.Errorf("ocrResp = %+v", ocrResp)
	}

	// GET /selectedText (hit & nothing selected)
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, localReq(http.MethodGet, "/selectedText", ""))
	if rec.Code != http.StatusOK || !strings.Contains(rec.Body.String(), "picked text") {
		t.Fatalf("GET /selectedText = %d %s", rec.Code, rec.Body.String())
	}
	selectedErr = selection.ErrNothingSelected
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, localReq(http.MethodGet, "/selectedText", ""))
	if rec.Code != http.StatusOK || strings.TrimSpace(rec.Body.String()) != "{}" {
		t.Fatalf("GET /selectedText empty = %d %s", rec.Code, rec.Body.String())
	}
}

func TestStreamTranslateEmitsIncrementalSSEChunks(t *testing.T) {
	eng := &fakeEngine{
		runPartial: func(_ context.Context, _ query.Request, onText func(*query.Response)) *query.Response {
			onText(&query.Response{
				Detected:  "en",
				Translate: []translate.Result{{Text: "你好", Streaming: true}},
				Partial:   true,
			})
			onText(&query.Response{
				Detected:  "en",
				Translate: []translate.Result{{Text: "你好，世界", Streaming: true}},
				Partial:   true,
			})
			return &query.Response{
				Detected:  "en",
				Translate: []translate.Result{{Text: "你好，世界！"}},
			}
		},
	}

	srv := New(Deps{Store: testStore(t), Engine: eng})
	if err := srv.Start("0"); err != nil {
		t.Fatalf("Start: %v", err)
	}
	defer srv.Stop(context.Background())

	req, err := http.NewRequest(http.MethodPost, "http://"+srv.Addr()+"/streamTranslate",
		strings.NewReader(`{"text":"hello world","serviceType":"Google","targetLanguage":"zh-CN"}`))
	if err != nil {
		t.Fatal(err)
	}
	req.Header.Set("Content-Type", "application/json")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatalf("Do: %v", err)
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		t.Fatalf("status = %d, want 200", resp.StatusCode)
	}
	if ct := resp.Header.Get("Content-Type"); !strings.Contains(ct, "text/event-stream") {
		t.Fatalf("Content-Type = %q, want text/event-stream", ct)
	}

	var chunks []StreamChunk
	sawDoneMarker := false
	sc := bufio.NewScanner(resp.Body)
	for sc.Scan() {
		line := strings.TrimSpace(sc.Text())
		if !strings.HasPrefix(line, "data:") {
			continue
		}
		payload := strings.TrimSpace(strings.TrimPrefix(line, "data:"))
		if payload == "[DONE]" {
			sawDoneMarker = true
			break
		}
		var c StreamChunk
		if err := json.Unmarshal([]byte(payload), &c); err != nil {
			t.Fatalf("unmarshal chunk %q: %v", payload, err)
		}
		chunks = append(chunks, c)
	}
	if err := sc.Err(); err != nil {
		t.Fatalf("scan: %v", err)
	}
	if !sawDoneMarker {
		t.Fatal("SSE stream did not terminate with data: [DONE]")
	}
	if len(chunks) != 3 {
		t.Fatalf("chunks = %d (%+v), want 3", len(chunks), chunks)
	}
	if chunks[0].Delta != "你好" || chunks[1].Delta != "，世界" || chunks[2].Delta != "！" || !chunks[2].Done {
		t.Errorf("unexpected deltas: %+v", chunks)
	}
	if chunks[2].TranslatedText != "你好，世界！" {
		t.Errorf("final translatedText = %q", chunks[2].TranslatedText)
	}
}

func TestConcurrentStartStopIsRaceFree(t *testing.T) {
	srv := New(Deps{Store: testStore(t), Engine: &fakeEngine{}})

	var wg sync.WaitGroup
	for i := range 8 {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			for range 5 {
				if i%2 == 0 {
					_ = srv.Start("0")
					_ = srv.Addr()
					_ = srv.Running()
				} else {
					ctx, cancel := context.WithTimeout(context.Background(), time.Second)
					_ = srv.Stop(ctx)
					cancel()
				}
			}
		}(i)
	}
	wg.Wait()

	// Ensure clean stop leaves server shut down.
	if err := srv.Stop(context.Background()); err != nil {
		t.Fatalf("final Stop: %v", err)
	}
	if srv.Running() || srv.Addr() != "" {
		t.Errorf("server still running after Stop: running=%v addr=%q", srv.Running(), srv.Addr())
	}

	// Verify we can start again and serve a real HTTP request.
	if err := srv.Start("0"); err != nil {
		t.Fatalf("restart: %v", err)
	}
	defer srv.Stop(context.Background())

	res, err := http.Get("http://" + srv.Addr() + "/")
	if err != nil {
		t.Fatalf("GET /: %v", err)
	}
	_ = res.Body.Close()
	if res.StatusCode != http.StatusOK {
		t.Fatalf("GET / = %d, want 200", res.StatusCode)
	}

	// Verify Sync(false, ...) cleanly stops it.
	if err := srv.Sync(false, ""); err != nil {
		t.Fatalf("Sync(false): %v", err)
	}
	if srv.Running() {
		t.Error("expected server stopped after Sync(false)")
	}
}

func TestStreamTranslateErrorMidStreamAndPreStream(t *testing.T) {
	// Pre-stream failure returns 502 JSON.
	failPre := New(Deps{
		Store: testStore(t),
		Engine: &fakeEngine{
			runPartial: func(_ context.Context, _ query.Request, _ func(*query.Response)) *query.Response {
				return &query.Response{Translate: []translate.Result{{Error: "upstream failed"}}}
			},
		},
	})
	rec := httptest.NewRecorder()
	failPre.Handler().ServeHTTP(rec, localReq(http.MethodPost, "/streamTranslate", `{"text":"hi","serviceType":"Google"}`))
	if rec.Code != http.StatusBadGateway {
		t.Errorf("pre-stream error status = %d, want 502", rec.Code)
	}

	// Mid-stream failure after partial chunk emits SSE error + [DONE].
	failMid := New(Deps{
		Store: testStore(t),
		Engine: &fakeEngine{
			runPartial: func(_ context.Context, _ query.Request, onText func(*query.Response)) *query.Response {
				onText(&query.Response{Translate: []translate.Result{{Text: "part1", Streaming: true}}})
				return &query.Response{Translate: []translate.Result{{Error: "connection reset"}}}
			},
		},
	})
	rec = httptest.NewRecorder()
	failMid.Handler().ServeHTTP(rec, localReq(http.MethodPost, "/streamTranslate", `{"text":"hi","serviceType":"Google"}`))
	if rec.Code != http.StatusOK {
		t.Errorf("mid-stream error status = %d, want 200 SSE", rec.Code)
	}
	body := rec.Body.String()
	if !strings.Contains(body, `"error":"connection reset"`) || !strings.Contains(body, "data: [DONE]") {
		t.Errorf("mid-stream SSE body missing error or DONE:\n%s", body)
	}
}

func TestServiceKindAliases(t *testing.T) {
	cfg := testStore(t).Get()
	// Ensure darwin-only Apple Dictionary is present so alias resolution is
	// verified on Linux/Windows CI runners too.
	cfg.Dict = append(cfg.Dict, settings.Provider{
		ID: "dict-apple-test", Category: settings.CatDict, Kind: "apple", Label: "苹果词典", Enabled: true,
	})
	for _, tc := range []struct {
		name, kind, cat string
	}{
		{"Google", "google", "translate"},
		{"microsoft", "bing", "translate"},
		{"chatgpt", "openai", "translate"},
		{"youdao", "youdao", "translate"},
		{"AppleDictionary", "apple", "dict"},
	} {
		kind, cat, ok := ServiceKind(cfg, tc.name)
		if !ok || kind != tc.kind || cat != tc.cat {
			t.Errorf("ServiceKind(%q) = %q/%q/%v, want %q/%q", tc.name, kind, cat, ok, tc.kind, tc.cat)
		}
	}
	if _, _, ok := ServiceKind(cfg, "NonExistent"); ok {
		t.Error("unknown service accepted")
	}
}

func TestDictionaryEntryRoundTrip(t *testing.T) {
	if got := DictionaryEntryFrom([]dict.Result{{Entries: []dict.Entry{{Word: "hi", Text: "plain only"}}}}); got != nil {
		t.Errorf("plain-only entry became %+v, want nil", got)
	}
	e := DictionaryEntryOf(dict.Entry{
		Word:        "hello",
		Phonetics:   []dict.Phonetic{{Lang: "en", Symbol: "həˈləʊ", Audio: "https://example.test/a.mp3"}},
		Definitions: []dict.Definition{{Pos: "int.", Meanings: []string{"你好", "喂"}}},
		Exchange:    []string{"复数：hellos", "过去式: helloed, hellos"},
		Exams:       []string{"CET4"},
	})
	if len(e.Phonetics) != 1 || len(e.Parts) != 1 || len(e.Exchanges) != 2 || len(e.Tags) != 1 {
		t.Fatalf("DictionaryEntryOf = %+v", e)
	}
	if errors.Is(firstDictError([]dict.Result{{Error: "boom"}}), nil) {
		t.Error("expected error")
	}
}
