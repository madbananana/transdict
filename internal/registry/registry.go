// Package registry provides a generic, thread-safe, deterministically ordered
// provider registry shared by dict, ocr, translate, and tts.
package registry

import (
	"slices"
	"strings"
	"sync"

	"transdict/internal/settings"
)

// Factory builds a provider implementation from its persisted configuration.
type Factory[P any] func(p settings.Provider) (P, error)

type entry[P any] struct {
	meta settings.ServiceType
	make Factory[P]
}

// Registry stores provider metadata and constructors for a single pipeline
// category (ocr, translate, dict, or tts).
type Registry[P any] struct {
	mu       sync.RWMutex
	category settings.Category
	entries  map[settings.ProviderKind]entry[P]
}

// New creates an empty registry bound to category.
func New[P any](category settings.Category) *Registry[P] {
	return &Registry[P]{
		category: category,
		entries:  make(map[settings.ProviderKind]entry[P]),
	}
}

// Register adds or replaces a service kind. Category is stamped so a provider
// cannot register itself into the wrong pipeline stage.
func (r *Registry[P]) Register(meta settings.ServiceType, f Factory[P]) {
	meta.Category = r.category
	r.mu.Lock()
	r.entries[meta.Kind] = entry[P]{meta: meta, make: f}
	r.mu.Unlock()
}

// Types returns every registered service type sorted deterministically by Kind.
func (r *Registry[P]) Types() []settings.ServiceType {
	r.mu.RLock()
	out := make([]settings.ServiceType, 0, len(r.entries))
	for _, e := range r.entries {
		out = append(out, e.meta)
	}
	r.mu.RUnlock()
	slices.SortFunc(out, func(a, b settings.ServiceType) int {
		return strings.Compare(a.Kind, b.Kind)
	})
	return out
}

// Meta returns the registered metadata for kind.
func (r *Registry[P]) Meta(kind settings.ProviderKind) (settings.ServiceType, bool) {
	r.mu.RLock()
	e, ok := r.entries[kind]
	r.mu.RUnlock()
	if !ok {
		return settings.ServiceType{}, false
	}
	return e.meta, true
}

// New constructs the provider for p. found is false when p.Kind is not
// registered so the caller can return its category-specific UnknownKind error.
func (r *Registry[P]) New(p settings.Provider) (impl P, found bool, err error) {
	r.mu.RLock()
	e, ok := r.entries[p.Kind]
	r.mu.RUnlock()
	if !ok {
		return impl, false, nil
	}
	impl, err = e.make(p)
	return impl, true, err
}

// Ready reports whether p refers to a registered kind, is enabled, and carries
// all required fields.
func (r *Registry[P]) Ready(p settings.Provider) bool {
	m, ok := r.Meta(p.Kind)
	return ok && p.Enabled && p.IsReady(m)
}
