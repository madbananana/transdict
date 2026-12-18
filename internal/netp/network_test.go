package netp

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

// timeoutErr is what a socket gives up with — DNS, a dead peer. net.Error is the
// only shape that says so, and Reason has to catch it as well as the deadline.
type timeoutErr struct{}

func (timeoutErr) Error() string   { return "dial tcp: i/o timeout" }
func (timeoutErr) Timeout() bool   { return true }
func (timeoutErr) Temporary() bool { return true }

func TestSetTimeoutMovesEveryClient(t *testing.T) {
	defer SetTimeout(0)
	// 内置默认: each provider keeps the number it was written with, because a
	// dictionary round trip and a vision model do not take the same time.
	SetTimeout(0)
	if got := Client(15 * time.Second).Timeout; got != 15*time.Second {
		t.Fatalf("默认超时 = %v，期望服务自带的 15s", got)
	}
	SetTimeout(90)
	if got := Client(15 * time.Second).Timeout; got != 90*time.Second {
		t.Fatalf("设置后超时 = %v，期望 90s", got)
	}
	// A client built after the change is what picks it up, which is why the
	// pipeline constructs providers per query rather than caching them.
	if got := Timeout(time.Minute); got != 90*time.Second {
		t.Fatalf("Timeout = %v，期望 90s", got)
	}
	SetTimeout(-5)
	if got := Timeout(time.Minute); got != time.Minute {
		t.Fatalf("负数应回到默认，得到 %v", got)
	}
}

func TestReasonNamesTheDeadline(t *testing.T) {
	defer SetTimeout(0)
	if got := Reason(nil); got != "" {
		t.Errorf("nil = %q，期望空", got)
	}
	if got := Reason(context.DeadlineExceeded); got != "服务响应超时" {
		t.Errorf("上下文超时 = %q", got)
	}
	if got := Reason(timeoutErr{}); got != "服务响应超时" {
		t.Errorf("socket 超时 = %q", got)
	}
	// A service that answered, badly, is not a timeout: its own message is what
	// the user needs to see.
	denied := errors.New("HTTP 403：密钥无效")
	if got := Reason(denied); got != "HTTP 403：密钥无效" {
		t.Errorf("非超时错误被改写 = %q", got)
	}
}

// The client timeout is Go's own deadline error wrapped in http's message, so
// this is the test that says Reason works for the wall providers hit rather
// than only the one the pipeline sets.
func TestReasonNamesAClientTimeout(t *testing.T) {
	block := make(chan struct{})
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		<-block
	}))
	defer func() {
		close(block)
		srv.Close()
	}()

	_, err := Client(20 * time.Millisecond).Get(srv.URL)
	if err == nil {
		t.Fatal("慢响应未被客户端超时打断")
	}
	if got := Reason(err); got != "服务响应超时" {
		t.Fatalf("Reason(%v) = %q，期望超时文案", err, got)
	}
}

func TestStreamClientAllowsLongBodyButBoundsHeaders(t *testing.T) {
	defer SetTimeout(0)
	SetTimeout(0)

	c := StreamClient()
	if c.Timeout != 0 {
		t.Fatalf("StreamClient.Timeout = %v, want 0", c.Timeout)
	}

	// Fast headers followed by slow streaming body exceeding header timeout must succeed.
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.WriteHeader(http.StatusOK)
		if f, ok := w.(http.Flusher); ok {
			f.Flush()
		}
		time.Sleep(60 * time.Millisecond)
		_, _ = w.Write([]byte("data: ok\n\n"))
	}))
	defer srv.Close()

	stream := StreamClientWithHeaderTimeout(30 * time.Millisecond)
	resp, err := stream.Get(srv.URL)
	if err != nil {
		t.Fatalf("streaming body unexpectedly failed: %v", err)
	}
	resp.Body.Close()

	// Hanging before headers must fail with header timeout.
	hang := make(chan struct{})
	slowHdr := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		<-hang
	}))
	defer func() {
		close(hang)
		slowHdr.Close()
	}()
	_, err = StreamClientWithHeaderTimeout(25 * time.Millisecond).Get(slowHdr.URL)
	if err == nil {
		t.Fatal("expected ResponseHeaderTimeout error")
	}
	if got := Reason(err); got != "服务响应超时" {
		t.Fatalf("Reason(%v) = %q, want 服务响应超时", err, got)
	}
}

func TestReasonRedactsSecretsInURLsAndHeaders(t *testing.T) {
	cases := []struct {
		name     string
		err      error
		leaked   []string
		retained string
	}{
		{
			name: "url query key and access_token",
			err: errors.New(
				`Post "https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent?key=AIzaSecret123&access_token=tok_xyz&lang=zh": dial tcp refused`,
			),
			leaked:   []string{"AIzaSecret123", "tok_xyz"},
			retained: "lang=zh",
		},
		{
			name:     "bearer and deepl tokens",
			err:      errors.New("auth failed: Authorization: Bearer sk-live-99999 and DeepL-Auth-Key dl-secret:fx"),
			leaked:   []string{"sk-live-99999", "dl-secret:fx"},
			retained: "[REDACTED]",
		},
		{
			name:     "api_key apikey secret auth_key token",
			err:      errors.New("GET https://example.com/x?api_key=aaa&apikey=bbb&secret=ccc&auth_key=ddd&token=eee failed"),
			leaked:   []string{"aaa", "bbb", "ccc", "ddd", "eee"},
			retained: "https://example.com/x?",
		},
		{
			name:     "proxy credentials",
			err:      errors.New("proxyconnect tcp: http://alice:hunter2@127.0.0.1:7890: refused"),
			leaked:   []string{"hunter2"},
			retained: "127.0.0.1:7890",
		},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			got := Reason(tc.err)
			for _, secret := range tc.leaked {
				if contains(got, secret) {
					t.Errorf("Reason leaked %q in %q", secret, got)
				}
			}
			if !contains(got, tc.retained) {
				t.Errorf("Reason(%v) = %q, expected to retain %q", tc.err, got, tc.retained)
			}
		})
	}

	if got := RedactURL("https://example.com/api?key=secret&q=hello&access_token=abc"); contains(got, "secret") || contains(got, "abc") || !contains(got, "q=hello") {
		t.Errorf("RedactURL = %q", got)
	}
}

func contains(s, sub string) bool {
	return len(sub) == 0 || (len(s) >= len(sub) && indexString(s, sub) >= 0)
}

func indexString(s, sub string) int {
	for i := 0; i <= len(s)-len(sub); i++ {
		if s[i:i+len(sub)] == sub {
			return i
		}
	}
	return -1
}
