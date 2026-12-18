package gui

import (
	"context"
	"fmt"
	"log"
	"net/http"
	"time"

	"transdict/internal/l10n"
	"transdict/internal/localapi"
	"transdict/internal/settings"
)

// The local API is Easydict's HTTP server: a handful of endpoints another app
// can call to translate, recognize text and read the selection. All HTTP
// routing, security middleware (Host/Origin/Content-Type), SSE streaming, and
// serialized Start/Stop/Sync lifecycle live in internal/localapi; this file is
// the thin bridge wiring Service to localapi.Server.

func (s *Service) newLocalAPI() *localapi.Server {
	var eng localapi.Engine
	if s.engine != nil {
		eng = s.engine
	}
	return localapi.New(localapi.Deps{
		Store:      s.cfg,
		Engine:     eng,
		Pasteboard: pasteboard{s},
	})
}

func (s *Service) localAPI() *localapi.Server {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.api == nil {
		s.api = s.newLocalAPI()
	}
	return s.api
}

func (s *Service) httpHandler() http.Handler {
	return s.localAPI().Handler()
}

// syncHTTPServer is a settings watcher, so flipping the switch or changing the
// port takes effect immediately under localapi's serialized lifecycle lock.
func (s *Service) syncHTTPServer(cfg settings.Config) {
	port := settings.DefaultHTTPPort
	if p, err := settings.NormalizeHTTPPort(cfg.HTTPPort); err == nil {
		port = p
	}
	if err := s.localAPI().Sync(cfg.EnableHTTPServer, port); err != nil {
		log.Printf("transdict: HTTP 服务启动失败: %v", err)
		if s.wails != nil {
			s.busy(settings.ContextMain, fmt.Sprintf(l10n.T("💥开启本地服务器失败，port: %s"), port))
		}
	}
}

func (s *Service) stopHTTPServer() {
	s.mu.Lock()
	api := s.api
	s.mu.Unlock()
	if api == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	_ = api.Stop(ctx)
}
