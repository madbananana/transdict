package translate

import (
	"transdict/internal/registry"
	"transdict/internal/settings"
)

type Factory func(p settings.Provider) (Provider, error)

var reg = registry.New[Provider](settings.CatTranslate)

// Register adds a service. Category is forced so a provider file cannot
// announce itself into the wrong pipeline stage.
func Register(meta settings.ServiceType, f Factory) {
	reg.Register(meta, registry.Factory[Provider](f))
}

func Types() []settings.ServiceType { return reg.Types() }

func Meta(kind settings.ProviderKind) (settings.ServiceType, bool) { return reg.Meta(kind) }

// New constructs the provider a configured entry refers to. AI services and
// plain HTTP translators share this interface: an AI answer is a translation
// whose text happens to be Markdown.
func New(p settings.Provider) (Provider, error) {
	impl, ok, err := reg.New(p)
	if !ok {
		return nil, &UnknownKind{Kind: p.Kind}
	}
	return impl, err
}

type UnknownKind struct{ Kind string }

func (e *UnknownKind) Error() string { return "未知的翻译服务：" + e.Kind }

func Ready(p settings.Provider) bool { return reg.Ready(p) }
