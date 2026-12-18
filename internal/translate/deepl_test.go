package translate

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"transdict/internal/settings"
)

func TestDeepLUsesAuthHeaderAndRoutesByKeySuffix(t *testing.T) {
	var freeHits, proHits int
	var gotAuth string
	var gotForm url.Values

	handler := func(hits *int) http.HandlerFunc {
		return func(w http.ResponseWriter, r *http.Request) {
			*hits++
			gotAuth = r.Header.Get("Authorization")
			raw, _ := io.ReadAll(r.Body)
			gotForm, _ = url.ParseQuery(string(raw))
			w.Header().Set("Content-Type", "application/json")
			_, _ = io.WriteString(w, `{"translations":[{"text":"你好","detected_source_language":"EN"},{"text":"世界"}]}`)
		}
	}
	freeSrv := httptest.NewServer(handler(&freeHits))
	defer freeSrv.Close()
	proSrv := httptest.NewServer(handler(&proHits))
	defer proSrv.Close()

	oldFree, oldPro := deeplFreeEndpoint, deeplProEndpoint
	deeplFreeEndpoint, deeplProEndpoint = freeSrv.URL, proSrv.URL
	t.Cleanup(func() {
		deeplFreeEndpoint, deeplProEndpoint = oldFree, oldPro
	})

	// Free key (:fx) routes to free endpoint and sends Authorization header, NOT form auth_key.
	p, err := New(settings.Provider{Kind: "deepl", APIKey: "my-free-key:fx"})
	if err != nil {
		t.Fatalf("New: %v", err)
	}
	out, detected, err := p.Translate(context.Background(), "hello world", "auto", "zh-CN")
	if err != nil {
		t.Fatalf("Translate: %v", err)
	}
	if out != "你好世界" || detected != "en" {
		t.Errorf("got (%q, %q), want (你好世界, en)", out, detected)
	}
	if freeHits != 1 || proHits != 0 {
		t.Errorf("hits free=%d pro=%d, want 1, 0", freeHits, proHits)
	}
	if gotAuth != "DeepL-Auth-Key my-free-key:fx" {
		t.Errorf("Authorization = %q, want DeepL-Auth-Key my-free-key:fx", gotAuth)
	}
	if gotForm.Has("auth_key") {
		t.Errorf("form should not contain deprecated auth_key: %v", gotForm)
	}
	if gotForm.Get("target_lang") != "ZH" || gotForm.Has("source_lang") {
		t.Errorf("form = %v", gotForm)
	}

	// Pro key routes to pro endpoint and forwards explicit source_lang.
	pro, err := New(settings.Provider{Kind: "deepl", APIKey: "my-pro-key"})
	if err != nil {
		t.Fatalf("New pro: %v", err)
	}
	if _, _, err := pro.Translate(context.Background(), "bonjour", "fr", "en"); err != nil {
		t.Fatalf("Translate pro: %v", err)
	}
	if proHits != 1 {
		t.Errorf("proHits = %d, want 1", proHits)
	}
	if gotAuth != "DeepL-Auth-Key my-pro-key" {
		t.Errorf("pro Authorization = %q", gotAuth)
	}
	if gotForm.Get("source_lang") != "FR" || gotForm.Get("target_lang") != "EN" {
		t.Errorf("pro form = %v", gotForm)
	}
}

func TestDeepLReportsHTTPErrors(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusForbidden)
		_, _ = io.WriteString(w, `{"message":"Authorization failure"}`)
	}))
	defer srv.Close()

	oldPro := deeplProEndpoint
	deeplProEndpoint = srv.URL
	t.Cleanup(func() { deeplProEndpoint = oldPro })

	p, err := New(settings.Provider{Kind: "deepl", APIKey: "bad-key"})
	if err != nil {
		t.Fatal(err)
	}
	_, _, err = p.Translate(context.Background(), "hello", "en", "zh-CN")
	if err == nil || !strings.Contains(err.Error(), "HTTP 403") {
		t.Fatalf("err = %v, want HTTP 403", err)
	}
}
