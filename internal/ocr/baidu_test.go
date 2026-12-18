package ocr

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync/atomic"
	"testing"

	"transdict/internal/settings"
)

func TestBaiduOCRCachesTokenAndHonorsContextLang(t *testing.T) {
	var tokenHits int32
	var lastLang string
	var ocrCalls int32

	mux := http.NewServeMux()
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&tokenHits, 1)
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"access_token":"tok-secret-1","expires_in":3600}`)
	})
	mux.HandleFunc("/ocr", func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&ocrCalls, 1)
		raw, _ := io.ReadAll(r.Body)
		vals, _ := url.ParseQuery(string(raw))
		lastLang = vals.Get("language_type")
		if r.URL.Query().Get("access_token") != "tok-secret-1" {
			t.Errorf("access_token = %q, want tok-secret-1", r.URL.Query().Get("access_token"))
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"words_result":[{"words":"line1"},{"words":"line2"}]}`)
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()

	oldTok, oldOCR := baiduTokenEndpoint, baiduOCREndpoint
	baiduTokenEndpoint, baiduOCREndpoint = srv.URL+"/token", srv.URL+"/ocr"
	t.Cleanup(func() {
		baiduTokenEndpoint, baiduOCREndpoint = oldTok, oldOCR
		baiduTokenMu.Lock()
		baiduTokens = map[string]baiduTokenEntry{}
		baiduTokenMu.Unlock()
	})

	// Construct two distinct instances (as query.Engine does per request).
	p1, err := New(settings.Provider{Kind: "baidu", APIKey: "ak", Secret: "sk"})
	if err != nil {
		t.Fatalf("New 1: %v", err)
	}
	blocks, err := p1.Recognize(ContextWithLang(context.Background(), "ja"), []byte("png"))
	if err != nil {
		t.Fatalf("Recognize 1: %v", err)
	}
	if len(blocks) != 2 || blocks[0].Text != "line1" || blocks[1].Text != "line2" {
		t.Fatalf("blocks = %+v", blocks)
	}
	if lastLang != "JAP" {
		t.Errorf("language_type for ja = %q, want JAP", lastLang)
	}

	p2, err := New(settings.Provider{Kind: "baidu", APIKey: "ak", Secret: "sk"})
	if err != nil {
		t.Fatalf("New 2: %v", err)
	}
	if _, err := p2.Recognize(ContextWithLang(context.Background(), "en-US"), []byte("png")); err != nil {
		t.Fatalf("Recognize 2: %v", err)
	}
	if lastLang != "ENG" {
		t.Errorf("language_type for en-US = %q, want ENG", lastLang)
	}
	if atomic.LoadInt32(&tokenHits) != 1 {
		t.Errorf("token endpoint hit %d times across 2 instances, want 1 (cached)", tokenHits)
	}
	if atomic.LoadInt32(&ocrCalls) != 2 {
		t.Errorf("ocrCalls = %d, want 2", ocrCalls)
	}
}

func TestBaiduOCRRefreshesExpiredTokenAndRedactsErrors(t *testing.T) {
	var tokenHits int32
	var ocrHits int32
	mux := http.NewServeMux()
	mux.HandleFunc("/token", func(w http.ResponseWriter, r *http.Request) {
		n := atomic.AddInt32(&tokenHits, 1)
		w.Header().Set("Content-Type", "application/json")
		if n == 1 {
			_, _ = io.WriteString(w, `{"access_token":"stale-tok","expires_in":3600}`)
			return
		}
		_, _ = io.WriteString(w, `{"access_token":"fresh-tok","expires_in":3600}`)
	})
	mux.HandleFunc("/ocr", func(w http.ResponseWriter, r *http.Request) {
		atomic.AddInt32(&ocrHits, 1)
		w.Header().Set("Content-Type", "application/json")
		if r.URL.Query().Get("access_token") == "stale-tok" {
			_, _ = io.WriteString(w, `{"error_code":111,"error_msg":"Access token expired"}`)
			return
		}
		_, _ = io.WriteString(w, `{"words_result":[{"words":"ok"}]}`)
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()

	oldTok, oldOCR := baiduTokenEndpoint, baiduOCREndpoint
	baiduTokenEndpoint, baiduOCREndpoint = srv.URL+"/token", srv.URL+"/ocr"
	t.Cleanup(func() {
		baiduTokenEndpoint, baiduOCREndpoint = oldTok, oldOCR
		baiduTokenMu.Lock()
		baiduTokens = map[string]baiduTokenEntry{}
		baiduTokenMu.Unlock()
	})

	p, err := New(settings.Provider{Kind: "baidu", APIKey: "ak2", Secret: "sk2"})
	if err != nil {
		t.Fatal(err)
	}
	blocks, err := p.Recognize(context.Background(), []byte("png"))
	if err != nil || len(blocks) != 1 || blocks[0].Text != "ok" {
		t.Fatalf("got (%+v, %v), want ok after refresh", blocks, err)
	}
	if atomic.LoadInt32(&tokenHits) != 2 || atomic.LoadInt32(&ocrHits) != 2 {
		t.Errorf("tokenHits=%d ocrHits=%d, want 2, 2", tokenHits, ocrHits)
	}

	// Transport failure to OCR endpoint must NOT leak access_token in error message.
	deadSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {}))
	deadURL := deadSrv.URL
	deadSrv.Close()
	baiduOCREndpoint = deadURL + "/ocr"

	_, err = p.Recognize(context.Background(), []byte("png"))
	if err == nil {
		t.Fatal("expected error against closed server")
	}
	if strings.Contains(err.Error(), "fresh-tok") {
		t.Errorf("error leaked access_token: %v", err)
	}
}
