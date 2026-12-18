package registry

import (
	"sync"
	"testing"

	"transdict/internal/settings"
)

func TestRegistrySortedDeterministicOrder(t *testing.T) {
	r := New[string](settings.CatTranslate)
	for _, kind := range []string{"youdao", "alibaba", "google", "bing", "deepl"} {
		k := kind
		r.Register(settings.ServiceType{
			Kind:     k,
			Category: settings.CatDict, // must be overwritten by registry category
			Name:     k,
		}, func(p settings.Provider) (string, error) {
			return p.Kind, nil
		})
	}

	want := []string{"alibaba", "bing", "deepl", "google", "youdao"}
	for range 10 {
		types := r.Types()
		if len(types) != len(want) {
			t.Fatalf("Types() len = %d, want %d", len(types), len(want))
		}
		for i, w := range want {
			if types[i].Kind != w {
				t.Fatalf("Types()[%d].Kind = %q, want %q", i, types[i].Kind, w)
			}
			if types[i].Category != settings.CatTranslate {
				t.Errorf("Types()[%d].Category = %q, want %q", i, types[i].Category, settings.CatTranslate)
			}
		}
	}
}

func TestRegistryBuildMetaReadyAndConcurrentSafety(t *testing.T) {
	r := New[string](settings.CatDict)
	r.Register(settings.ServiceType{
		Kind: "alpha",
		Name: "Alpha",
		Fields: []settings.Field{
			{Key: settings.FieldAPIKey, Required: true},
		},
	}, func(p settings.Provider) (string, error) {
		return "built:" + p.APIKey, nil
	})

	if _, found, err := r.New(settings.Provider{Kind: "missing"}); found || err != nil {
		t.Fatalf("missing kind: found=%v err=%v", found, err)
	}
	got, found, err := r.New(settings.Provider{Kind: "alpha", APIKey: "k"})
	if !found || err != nil || got != "built:k" {
		t.Fatalf("alpha build: got=%q found=%v err=%v", got, found, err)
	}
	if r.Ready(settings.Provider{Kind: "alpha", Enabled: true}) {
		t.Error("Ready should be false when required APIKey is empty")
	}
	if !r.Ready(settings.Provider{Kind: "alpha", Enabled: true, APIKey: "k"}) {
		t.Error("Ready should be true when enabled and required fields present")
	}

	var wg sync.WaitGroup
	for range 8 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for range 50 {
				_ = r.Types()
				_, _ = r.Meta("alpha")
				_, _, _ = r.New(settings.Provider{Kind: "alpha", APIKey: "k"})
				_ = r.Ready(settings.Provider{Kind: "alpha", Enabled: true, APIKey: "k"})
			}
		}()
	}
	wg.Wait()
}
