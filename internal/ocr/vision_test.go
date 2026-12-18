package ocr

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"transdict/internal/settings"
)

func TestVisionNormalizesChatAndModelsURLs(t *testing.T) {
	for _, tc := range []struct {
		name    string
		baseURL string
	}{
		{name: "base v1", baseURL: "/v1"},
		{name: "full chat completions", baseURL: "/v1/chat/completions"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			var paths []string
			var gotAuth string
			srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				paths = append(paths, r.Method+" "+r.URL.Path)
				gotAuth = r.Header.Get("Authorization")
				w.Header().Set("Content-Type", "application/json")
				if r.Method == http.MethodGet {
					_, _ = io.WriteString(w, `{"data":[{"id":"gpt-4o-mini"},{"id":"gpt-4o"}]}`)
					return
				}
				_, _ = io.WriteString(w, `{"choices":[{"message":{"content":"第一行\n第二行"}}]}`)
			}))
			defer srv.Close()

			p, err := New(settings.Provider{
				Kind:    "vision",
				BaseURL: srv.URL + tc.baseURL,
				APIKey:  "sk-vision",
				Model:   "gpt-4o-mini",
			})
			if err != nil {
				t.Fatalf("New: %v", err)
			}
			blocks, err := p.Recognize(context.Background(), []byte("png"))
			if err != nil {
				t.Fatalf("Recognize: %v", err)
			}
			if len(blocks) != 2 || blocks[0].Text != "第一行" || blocks[1].Text != "第二行" {
				t.Fatalf("blocks = %+v", blocks)
			}
			lister, ok := p.(ModelLister)
			if !ok {
				t.Fatal("vision 必须实现 ModelLister")
			}
			models, err := lister.ListModels(context.Background())
			if err != nil {
				t.Fatalf("ListModels: %v", err)
			}
			if len(models) != 2 || models[0] != "gpt-4o-mini" || models[1] != "gpt-4o" {
				t.Errorf("models = %v", models)
			}
			if gotAuth != "Bearer sk-vision" {
				t.Errorf("Authorization = %q", gotAuth)
			}
			want := "POST /v1/chat/completions,GET /v1/models"
			if strings.Join(paths, ",") != want {
				t.Errorf("paths = %q, want %q", strings.Join(paths, ","), want)
			}
		})
	}
}

func TestVisionSupportsPartArrayAndReportsErrors(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		_, _ = io.WriteString(w, `{"choices":[{"message":{"content":[{"type":"text","text":"hello\n"},{"type":"text","text":"world"}]}}]}`)
	}))
	defer srv.Close()

	p, err := New(settings.Provider{Kind: "vision", BaseURL: srv.URL, APIKey: "k"})
	if err != nil {
		t.Fatal(err)
	}
	blocks, err := p.Recognize(context.Background(), []byte("png"))
	if err != nil {
		t.Fatalf("Recognize: %v", err)
	}
	if len(blocks) != 2 || blocks[0].Text != "hello" || blocks[1].Text != "world" {
		t.Fatalf("blocks = %+v", blocks)
	}

	errSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.WriteHeader(http.StatusUnauthorized)
		_, _ = io.WriteString(w, `{"error":{"message":"bad key"}}`)
	}))
	defer errSrv.Close()
	p2, _ := New(settings.Provider{Kind: "vision", BaseURL: errSrv.URL, APIKey: "bad"})
	if _, err := p2.Recognize(context.Background(), []byte("png")); err == nil || !strings.Contains(err.Error(), "HTTP 401") {
		t.Errorf("err = %v, want HTTP 401", err)
	}
	if _, err := p2.(ModelLister).ListModels(context.Background()); err == nil || !strings.Contains(err.Error(), "HTTP 401") {
		t.Errorf("ListModels err = %v, want HTTP 401", err)
	}
}
