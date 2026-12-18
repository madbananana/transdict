// Package localapi serves Transdict's loopback-only HTTP integration API
// (compatible with Easydict's local server endpoints) with Host/Origin/
// Content-Type security middleware and real SSE streaming translation.
package localapi

import (
	"context"
	"errors"
	"log"
	"mime"
	"net"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"transdict/internal/ocr"
	"transdict/internal/query"
	"transdict/internal/selection"
	"transdict/internal/settings"
)

const (
	maxHTTPBody = 1 << 20  // 1 MiB for JSON text endpoints
	maxOCRBody  = 10 << 20 // 10 MiB for /ocr image payloads

	readHeaderTimeout = 10 * time.Second
	idleTimeout       = 60 * time.Second
	shutdownTimeout   = 5 * time.Second
)

// Engine is the subset of *query.Engine required by localapi. Defining it as an
// interface keeps localapi decoupled from concrete query wiring and trivially
// testable.
type Engine interface {
	Run(ctx context.Context, req query.Request) *query.Response
	RunPartial(ctx context.Context, req query.Request, onText func(*query.Response)) *query.Response
	OCRStage(ctx context.Context, cfg settings.Config, req query.Request) []ocr.Outcome
}

// Deps configures a localapi Server.
type Deps struct {
	Store         *settings.Store
	Engine        Engine
	Pasteboard    selection.Pasteboard
	GrabSelection func() (string, error)
}

// Server owns the lifecycle of Transdict's loopback HTTP API.
type Server struct {
	deps Deps

	lifecycleMu sync.Mutex

	mu   sync.Mutex
	srv  *http.Server
	port string
	addr string
	done chan struct{}
}

// New constructs a stopped localapi Server.
func New(deps Deps) *Server {
	return &Server{deps: deps}
}

// Handler returns the HTTP handler chain with security middleware applied.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /{$}", s.handleHello)
	mux.HandleFunc("POST /translate", s.handleTranslate)
	mux.HandleFunc("POST /streamTranslate", s.handleStreamTranslate)
	mux.HandleFunc("POST /ocr", s.handleOCR)
	mux.HandleFunc("POST /detect", s.handleDetect)
	mux.HandleFunc("GET /selectedText", s.handleSelectedText)
	return securityMiddleware(mux)
}

// Sync reconciles the running server with the user's EnableHTTPServer and
// HTTPPort settings. Concurrent calls are serialized.
func (s *Server) Sync(enabled bool, port string) error {
	if !enabled {
		ctx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
		defer cancel()
		return s.Stop(ctx)
	}
	return s.Start(port)
}

// Start binds 127.0.0.1:<port> and starts serving. Port "0" selects an
// ephemeral port. If already running on the same explicit port, Start is a
// no-op; if running on a different port, the previous server is gracefully
// shut down first.
func (s *Server) Start(port string) error {
	trimmed := strings.TrimSpace(port)
	if trimmed != "0" {
		norm, err := settings.NormalizeHTTPPort(trimmed)
		if err != nil {
			return err
		}
		trimmed = norm
	}

	s.lifecycleMu.Lock()
	defer s.lifecycleMu.Unlock()

	s.mu.Lock()
	running := s.srv != nil
	samePort := running && trimmed != "0" && s.port == trimmed
	s.mu.Unlock()
	if samePort {
		return nil
	}
	if running {
		ctx, cancel := context.WithTimeout(context.Background(), shutdownTimeout)
		_ = s.stopLocked(ctx)
		cancel()
	}

	ln, err := net.Listen("tcp", net.JoinHostPort("127.0.0.1", trimmed))
	if err != nil {
		return err
	}

	srv := &http.Server{
		Handler:           s.Handler(),
		ReadHeaderTimeout: readHeaderTimeout,
		IdleTimeout:       idleTimeout,
	}
	done := make(chan struct{})

	s.mu.Lock()
	s.srv = srv
	s.port = trimmed
	s.addr = ln.Addr().String()
	s.done = done
	s.mu.Unlock()

	go func() {
		defer close(done)
		if err := srv.Serve(ln); err != nil && !errors.Is(err, http.ErrServerClosed) {
			log.Printf("transdict: HTTP 服务: %v", err)
		}
	}()
	return nil
}

// Stop gracefully shuts down the server and waits for the serve goroutine to
// exit. Stopping an already stopped server is a no-op.
func (s *Server) Stop(ctx context.Context) error {
	s.lifecycleMu.Lock()
	defer s.lifecycleMu.Unlock()
	return s.stopLocked(ctx)
}

func (s *Server) stopLocked(ctx context.Context) error {
	s.mu.Lock()
	srv := s.srv
	done := s.done
	s.srv = nil
	s.port = ""
	s.addr = ""
	s.done = nil
	s.mu.Unlock()

	if srv == nil {
		return nil
	}
	if ctx == nil {
		var cancel context.CancelFunc
		ctx, cancel = context.WithTimeout(context.Background(), shutdownTimeout)
		defer cancel()
	}
	err := srv.Shutdown(ctx)
	if err != nil {
		_ = srv.Close()
	}
	if done != nil {
		<-done
	}
	return err
}

// Addr returns the bound "127.0.0.1:<port>" address, or "" when stopped.
func (s *Server) Addr() string {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.addr
}

// Running reports whether the server is currently listening.
func (s *Server) Running() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.srv != nil
}

func securityMiddleware(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if !isLoopbackHostHeader(r.Host) {
			writeHTTPError(w, http.StatusForbidden, errors.New("forbidden host"))
			return
		}
		if !isAllowedOrigin(r.Header.Get("Origin")) {
			writeHTTPError(w, http.StatusForbidden, errors.New("forbidden origin"))
			return
		}
		if strings.EqualFold(strings.TrimSpace(r.Header.Get("Sec-Fetch-Site")), "cross-site") {
			writeHTTPError(w, http.StatusForbidden, errors.New("forbidden cross-site request"))
			return
		}
		if r.Method == http.MethodPost {
			mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
			if err != nil || !strings.EqualFold(mediaType, "application/json") {
				writeHTTPError(w, http.StatusUnsupportedMediaType, errors.New("Content-Type must be application/json"))
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func isLoopbackHostHeader(hostHeader string) bool {
	hostHeader = strings.TrimSpace(hostHeader)
	if hostHeader == "" {
		return false
	}
	host := hostHeader
	if h, _, err := net.SplitHostPort(hostHeader); err == nil {
		host = h
	} else if strings.HasPrefix(hostHeader, "[") && strings.HasSuffix(hostHeader, "]") {
		host = strings.TrimSuffix(strings.TrimPrefix(hostHeader, "["), "]")
	}
	return isLoopbackHost(host)
}

func isAllowedOrigin(origin string) bool {
	origin = strings.TrimSpace(origin)
	if origin == "" {
		return true
	}
	u, err := url.Parse(origin)
	if err != nil || u.Host == "" {
		return false
	}
	scheme := strings.ToLower(u.Scheme)
	if scheme != "http" && scheme != "https" {
		return false
	}
	return isLoopbackHost(u.Hostname())
}

func isLoopbackHost(host string) bool {
	host = strings.TrimSpace(strings.ToLower(host))
	if host == "localhost" {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
