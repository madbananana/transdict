package gui

import (
	"encoding/json"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"

	"transdict/internal/dict"
	"transdict/internal/localapi"
)

func loopbackRequest(method, path, body string) *http.Request {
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

func TestHTTPServerGreetsOnTheRootPath(t *testing.T) {
	s := &Service{cfg: testStore(t)}
	rec := httptest.NewRecorder()
	s.httpHandler().ServeHTTP(rec, loopbackRequest(http.MethodGet, "/", ""))
	if rec.Code != http.StatusOK {
		t.Fatalf("GET / = %d, want 200", rec.Code)
	}
	if body := rec.Body.String(); !strings.Contains(body, "Transdict") {
		t.Errorf("GET / body = %q, want the server greeting", body)
	}
	// The greeting is the root only: an unknown path is a 404, not the greeting.
	miss := httptest.NewRecorder()
	s.httpHandler().ServeHTTP(miss, loopbackRequest(http.MethodGet, "/nope", ""))
	if miss.Code != http.StatusNotFound {
		t.Errorf("GET /nope = %d, want 404", miss.Code)
	}
}

func TestHTTPBridgeEnforcesSecurityMiddleware(t *testing.T) {
	s := &Service{cfg: testStore(t)}
	h := s.httpHandler()

	// DNS rebinding / non-loopback Host rejected.
	badHost := httptest.NewRequest(http.MethodGet, "http://evil.example/", nil)
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, badHost)
	if rec.Code != http.StatusForbidden {
		t.Errorf("non-loopback Host = %d, want 403", rec.Code)
	}

	// Cross-origin CSRF rejected.
	badOrigin := loopbackRequest(http.MethodPost, "/detect", `{"text":"hello"}`)
	badOrigin.Header.Set("Origin", "https://evil.example")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, badOrigin)
	if rec.Code != http.StatusForbidden {
		t.Errorf("cross-origin Origin = %d, want 403", rec.Code)
	}

	// Non-JSON Content-Type rejected.
	badCT := httptest.NewRequest(http.MethodPost, "http://127.0.0.1:8080/detect", strings.NewReader(`{"text":"hi"}`))
	badCT.Header.Set("Content-Type", "text/plain")
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, badCT)
	if rec.Code != http.StatusUnsupportedMediaType {
		t.Errorf("text/plain POST = %d, want 415", rec.Code)
	}
}

func TestHTTPTranslateRejectsWhatItCannotAnswer(t *testing.T) {
	s := &Service{cfg: testStore(t)}
	cases := []struct {
		name string
		body string
	}{
		{"empty text", `{"text":"","serviceType":"Google","targetLanguage":"zh-CN"}`},
		{"unknown service", `{"text":"hello","serviceType":"Nope","targetLanguage":"zh-CN"}`},
		{"not JSON", `not json`},
	}
	for _, tc := range cases {
		rec := httptest.NewRecorder()
		s.httpHandler().ServeHTTP(rec, loopbackRequest(http.MethodPost, "/translate", tc.body))
		if rec.Code != http.StatusBadRequest {
			t.Errorf("%s: status = %d, want 400", tc.name, rec.Code)
		}
	}
}

func TestHTTPEndpointsRejectMissingInput(t *testing.T) {
	s := &Service{cfg: testStore(t)}
	for path, body := range map[string]string{
		"/ocr":    `{}`,
		"/detect": `{"text":"  "}`,
	} {
		rec := httptest.NewRecorder()
		s.httpHandler().ServeHTTP(rec, loopbackRequest(http.MethodPost, path, body))
		if rec.Code != http.StatusBadRequest {
			t.Errorf("POST %s = %d, want 400", path, rec.Code)
		}
	}
}

func TestServiceKindReadsEasydictServiceNames(t *testing.T) {
	cfg := testStore(t).Get()
	cases := []struct {
		name     string
		kind     string
		category string
	}{
		{"Google", "google", "translate"},
		{"youdao", "youdao", "translate"},
		{"OpenAI", "openai", "translate"},
		{"microsoft", "bing", "translate"},
	}
	if runtime.GOOS == "darwin" {
		cases = append(cases,
			struct {
				name     string
				kind     string
				category string
			}{"AppleDictionary", "apple", "dict"},
			struct {
				name     string
				kind     string
				category string
			}{"Apple", "apple", "translate"},
		)
	}
	for _, tc := range cases {
		kind, category, ok := localapi.ServiceKind(cfg, tc.name)
		if !ok || kind != tc.kind || category != tc.category {
			t.Errorf("ServiceKind(%q) = %q/%q/%v, want %q/%q", tc.name, kind, category, ok, tc.kind, tc.category)
		}
	}
	if _, _, ok := localapi.ServiceKind(cfg, "Nope"); ok {
		t.Error("an unknown serviceType was accepted")
	}
}

func TestDictionaryEntryKeepsEasydictJSONShape(t *testing.T) {
	entry := localapi.DictionaryEntryOf(dict.Entry{
		Word:      "hello",
		Phonetics: []dict.Phonetic{{Lang: "en", Symbol: "həˈləʊ", Audio: "https://audio.test/hello"}},
		Definitions: []dict.Definition{
			{Pos: "int.", Meanings: []string{"你好", "喂"}},
		},
		Exchange: []string{"复数：hellos", "过去式: helloed, hellos"},
		Exams:    []string{"CET4"},
	})
	if len(entry.Phonetics) != 1 || entry.Phonetics[0].Value != "həˈləʊ" || entry.Phonetics[0].Language != "en" {
		t.Errorf("phonetics = %+v", entry.Phonetics)
	}
	if len(entry.Parts) != 1 || entry.Parts[0].Part != "int." || len(entry.Parts[0].Means) != 2 {
		t.Errorf("parts = %+v", entry.Parts)
	}
	if len(entry.Exchanges) != 2 || entry.Exchanges[1].Name != "过去式" ||
		len(entry.Exchanges[1].Words) != 2 {
		t.Errorf("exchanges = %+v", entry.Exchanges)
	}
	if len(entry.Tags) != 1 || entry.Tags[0] != "CET4" {
		t.Errorf("tags = %+v", entry.Tags)
	}

	data, err := json.Marshal(localapi.TranslationResponse{
		TranslatedText:  "你好",
		SourceLanguage:  "en",
		HTMLStrings:     []string{"<p>你好</p>"},
		DictionaryEntry: entry,
	})
	if err != nil {
		t.Fatalf("marshal: %v", err)
	}
	for _, key := range []string{`"translatedText"`, `"sourceLanguage"`, `"HTMLStrings"`, `"dictionaryEntry"`, `"speakURL"`} {
		if !strings.Contains(string(data), key) {
			t.Errorf("response JSON is missing %s: %s", key, data)
		}
	}
}

func TestDictionaryEntryFromSkipsAWordlessAnswer(t *testing.T) {
	wordless := []dict.Result{{Entries: []dict.Entry{{Word: "hello", Text: "a greeting"}}}}
	if got := localapi.DictionaryEntryFrom(wordless); got != nil {
		t.Errorf("an entry with only text became %+v, want no dictionaryEntry", got)
	}
	word := []dict.Result{{Entries: []dict.Entry{{Word: "hello",
		Definitions: []dict.Definition{{Pos: "int.", Meanings: []string{"你好"}}}}}}}
	got := localapi.DictionaryEntryFrom(word)
	if got == nil || len(got.Parts) != 1 {
		t.Fatalf("DictionaryEntryFrom(word) = %+v, want one part", got)
	}
}

func TestSyncHTTPServerListensAndStopsConcurrently(t *testing.T) {
	probe, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatalf("probe: %v", err)
	}
	port := probe.Addr().(*net.TCPAddr).Port
	_ = probe.Close()

	store := testStore(t)
	s := &Service{cfg: store}
	t.Cleanup(s.stopHTTPServer)

	cfg := store.Get()
	cfg.EnableHTTPServer = true
	cfg.HTTPPort = strconv.Itoa(port)
	s.syncHTTPServer(cfg)

	url := "http://127.0.0.1:" + cfg.HTTPPort + "/"
	var lastErr error
	for i := 0; i < 50; i++ {
		res, err := http.Get(url)
		if err == nil {
			body, _ := io.ReadAll(res.Body)
			_ = res.Body.Close()
			if res.StatusCode != http.StatusOK || !strings.Contains(string(body), "Transdict") {
				t.Fatalf("GET / = %d %q", res.StatusCode, body)
			}
			lastErr = nil
			break
		}
		lastErr = err
		time.Sleep(20 * time.Millisecond)
	}
	if lastErr != nil {
		t.Fatalf("server never answered: %v", lastErr)
	}

	// Concurrent Sync toggle calls must be serialized and race-free.
	var wg sync.WaitGroup
	for i := 0; i < 8; i++ {
		wg.Add(1)
		go func(i int) {
			defer wg.Done()
			c := cfg
			c.EnableHTTPServer = i%2 == 0
			s.syncHTTPServer(c)
		}(i)
	}
	wg.Wait()

	cfg.EnableHTTPServer = false
	s.syncHTTPServer(cfg)
	if s.localAPI().Running() {
		t.Error("server still marked running after EnableHTTPServer=false")
	}
	if _, err := http.Get(url); err == nil {
		t.Error("the server still answers after 启用 HTTP 服务 was turned off")
	}
}
