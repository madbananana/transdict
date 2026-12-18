package ocr

import (
	"transdict/internal/registry"
	"transdict/internal/settings"
)

// Factory builds a provider from its persisted configuration. A nil provider
// with a nil error is not a valid return: say what is missing instead.
type Factory func(p settings.Provider) (Provider, error)

var reg = registry.New[Provider](settings.CatOCR)

// Register adds a service. Category is forced so a provider file cannot
// announce itself into the wrong pipeline stage.
func Register(meta settings.ServiceType, f Factory) {
	reg.Register(meta, registry.Factory[Provider](f))
}

func Types() []settings.ServiceType { return reg.Types() }

func Meta(kind settings.ProviderKind) (settings.ServiceType, bool) { return reg.Meta(kind) }

// New constructs the provider a configured entry refers to.
func New(p settings.Provider) (Provider, error) {
	impl, ok, err := reg.New(p)
	if !ok {
		return nil, &UnknownKind{Kind: p.Kind}
	}
	return impl, err
}

type UnknownKind struct{ Kind string }

func (e *UnknownKind) Error() string { return "未知的 OCR 服务：" + e.Kind }

// Ready reports whether the entry has what it takes to be called.
func Ready(p settings.Provider) bool { return reg.Ready(p) }
