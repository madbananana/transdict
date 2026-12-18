// Package netp decides where the app's outbound HTTP goes and how long we wait
// for it.
//
// Every provider builds a plain http.Client, so they all share
// http.DefaultTransport. Replacing that one value at init — and never again —
// reaches two dozen services without touching a call site, while the proxy
// itself stays hot-swappable behind an atomic pointer.
//
// A proxy matters here more than in most apps: Google, Bing and DeepL are
// unreachable from the networks most users of a Chinese dictionary sit on, and
// Easydict answers that with a switch rather than a bug report.
//
// The deadline belongs here for the same reason. Each provider has always set
// its own http.Client timeout, so a 服务超时 setting that only moved the
// context deadline would still lose to a 15-second client; Client() is the one
// place the two are reconciled.
package netp

import (
	"context"
	"errors"
	"net"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

// chosen holds the explicit proxy in force, or nothing when the caller asked
// for 自动 and the operating system has none.
var chosen atomic.Pointer[url.URL]

// limit is the user's per-service wait in seconds. Zero leaves every provider
// on the timeout it was written with, which is why the default is zero rather
// than the smallest or largest number in the table.
var limit atomic.Int64

const defaultStreamHeaderTimeout = 60 * time.Second

var (
	baseTransport   *http.Transport
	streamMu        sync.Mutex
	streamHeader    time.Duration
	streamTransport *http.Transport
)

func init() {
	t, ok := http.DefaultTransport.(*http.Transport)
	if !ok {
		return
	}
	cloned := t.Clone()
	cloned.Proxy = route
	baseTransport = cloned
	http.DefaultTransport = cloned
}

// isLoopbackHost reports whether host names the local machine, which must
// never be sent through an outbound proxy (otherwise configuring a proxy for
// Google/OpenAI breaks local Ollama or LM Studio servers).
func isLoopbackHost(host string) bool {
	h := strings.ToLower(strings.TrimSpace(host))
	h = strings.TrimPrefix(h, "[")
	h = strings.TrimSuffix(h, "]")
	if h == "" {
		return false
	}
	if h == "localhost" || strings.HasSuffix(h, ".localhost") {
		return true
	}
	if ip := net.ParseIP(h); ip != nil && ip.IsLoopback() {
		return true
	}
	return false
}

// route is the transport hook installed once. It reads the atomic pointer at
// request time, so a settings change applies to the next query rather than to
// a transport nobody is allowed to swap mid-flight.
func route(req *http.Request) (*url.URL, error) {
	if req != nil && req.URL != nil && isLoopbackHost(req.URL.Hostname()) {
		return nil, nil
	}
	if u := chosen.Load(); u != nil {
		return u, nil
	}
	return http.ProxyFromEnvironment(req)
}

// Apply points every provider at raw: a proxy URL, a bare "host:port", or an
// empty string for 自动, which asks the operating system and then the
// HTTP_PROXY family. The old value stays in force when raw cannot be used —
// otherwise a typo would take down the proxy that was working.
func Apply(raw string) error {
	u, err := resolve(raw)
	if err != nil {
		return err
	}
	chosen.Store(u)
	return nil
}

// Check validates a proxy string without installing it, which is what the
// settings page does before writing.
func Check(raw string) error {
	_, err := resolve(raw)
	return err
}

// SetTimeout installs the per-service wait in seconds; zero restores each
// provider's own. It is called on every config change, so the next query feels
// it without a restart.
func SetTimeout(seconds int) {
	if seconds < 0 {
		seconds = 0
	}
	limit.Store(int64(seconds))
}

// Timeout returns def unless the user named a number of seconds to wait.
func Timeout(def time.Duration) time.Duration {
	if s := limit.Load(); s > 0 {
		return time.Duration(s) * time.Second
	}
	return def
}

// Client is the http.Client every provider should build. Leaving Transport nil
// keeps the shared one — and with it the proxy — while Timeout carries the
// setting, resolved when the provider is constructed rather than captured.
func Client(def time.Duration) *http.Client {
	return &http.Client{Timeout: Timeout(def)}
}

// StreamClient returns an http.Client suited for long-lived streaming responses
// (SSE, NDJSON). Client.Timeout is left at 0 so an active stream is never cut
// off mid-body; ResponseHeaderTimeout bounds waiting for the first response
// headers and the request context bounds total duration.
func StreamClient() *http.Client {
	return StreamClientWithHeaderTimeout(defaultStreamHeaderTimeout)
}

// StreamClientWithHeaderTimeout is StreamClient with an explicit default
// ResponseHeaderTimeout (still overridden when the user configures 服务超时).
func StreamClientWithHeaderTimeout(def time.Duration) *http.Client {
	ht := Timeout(def)
	streamMu.Lock()
	if streamTransport == nil || streamHeader != ht {
		var cloned *http.Transport
		if baseTransport != nil {
			cloned = baseTransport.Clone()
		} else {
			cloned = &http.Transport{}
		}
		cloned.Proxy = route
		cloned.ResponseHeaderTimeout = ht
		streamTransport = cloned
		streamHeader = ht
	}
	tr := streamTransport
	streamMu.Unlock()
	return &http.Client{Transport: tr}
}

var (
	secretQueryNames = map[string]bool{
		"key":           true,
		"api_key":       true,
		"apikey":        true,
		"access_token":  true,
		"token":         true,
		"secret":        true,
		"auth_key":      true,
		"client_secret": true,
		"appsecret":     true,
	}
	querySecretPattern  = regexp.MustCompile(`(?i)([?&](?:key|api_key|apikey|access_token|token|secret|auth_key|client_secret|appsecret)=)([^&\s"'#]+)`)
	bearerSecretPattern = regexp.MustCompile(`(?i)\b(Bearer|DeepL-Auth-Key)\s+([A-Za-z0-9._~+/:=-]+)`)
	urlCredsPattern     = regexp.MustCompile(`(?i)\b(https?|socks5h?)://([^:@/\s]+):([^@/\s]+)@`)
)

// RedactURL masks sensitive query parameters and embedded credentials in a URL
// while leaving non-sensitive parameters and path segments intact.
func RedactURL(raw string) string {
	u, err := url.Parse(raw)
	if err != nil {
		return RedactError(raw)
	}
	if u.User != nil {
		if _, hasPass := u.User.Password(); hasPass {
			u.User = url.User("[REDACTED]")
		}
	}
	if u.RawQuery != "" {
		parts := strings.Split(u.RawQuery, "&")
		changed := false
		for i, part := range parts {
			k, _, ok := strings.Cut(part, "=")
			if !ok {
				continue
			}
			decodedKey, err := url.QueryUnescape(k)
			if err != nil {
				decodedKey = k
			}
			if secretQueryNames[strings.ToLower(strings.TrimSpace(decodedKey))] {
				parts[i] = k + "=[REDACTED]"
				changed = true
			}
		}
		if changed {
			u.RawQuery = strings.Join(parts, "&")
		}
	}
	return u.String()
}

// RedactError masks URL query secrets, userinfo credentials, and auth header
// tokens in an error message so provider failures cannot leak API keys into
// the UI or log files.
func RedactError(msg string) string {
	if msg == "" {
		return ""
	}
	msg = querySecretPattern.ReplaceAllString(msg, "${1}[REDACTED]")
	msg = bearerSecretPattern.ReplaceAllString(msg, "${1} [REDACTED]")
	msg = urlCredsPattern.ReplaceAllString(msg, "${1}://[REDACTED]@")
	return msg
}

// Reason names an error the way a result row shows it. Giving up because of the
// deadline this package installed is the one failure the user caused, so it
// should read as a timeout rather than as the runtime's sentence about a
// context — and a fixed phrase is what both string tables can translate, which a
// formatted "waited 45 s" is not.
func Reason(err error) string {
	if err == nil {
		return ""
	}
	if deadlineHit(err) {
		return "服务响应超时"
	}
	var ue *url.Error
	if errors.As(err, &ue) && ue.URL != "" {
		sanitized := *ue
		sanitized.URL = RedactURL(ue.URL)
		return RedactError(sanitized.Error())
	}
	return RedactError(err.Error())
}

// deadlineHit covers both walls that can expire: the pipeline's context
// deadline and the provider's own client timeout, which since Go 1.18 also
// unwraps to DeadlineExceeded. net.Error catches what the socket itself gave up
// on, such as a DNS query that never answered.
func deadlineHit(err error) bool {
	if errors.Is(err, context.DeadlineExceeded) {
		return true
	}
	var netErr net.Error
	return errors.As(err, &netErr) && netErr.Timeout()
}

func resolve(raw string) (*url.URL, error) {
	target := strings.TrimSpace(raw)
	if target == "" {
		target = systemProxy()
		if target == "" {
			return nil, nil
		}
	}
	return parse(target)
}

// parse accepts "http://127.0.0.1:7890" and "socks5://127.0.0.1:7891" as well
// as the bare "127.0.0.1:7890" people copy out of a proxy client, which is an
// HTTP proxy rather than a syntax error.
func parse(raw string) (*url.URL, error) {
	if !strings.Contains(raw, "://") {
		raw = "http://" + raw
	}
	u, err := url.Parse(raw)
	if err != nil {
		return nil, errors.New("代理地址无法解析")
	}
	switch u.Scheme {
	case "http", "https", "socks5", "socks5h":
	default:
		return nil, errors.New("代理只支持 http、https 与 socks5")
	}
	if u.Host == "" {
		return nil, errors.New("代理缺少地址")
	}
	return u, nil
}
