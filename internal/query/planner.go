package query

import (
	"transdict/internal/dict"
	"transdict/internal/ocr"
	"transdict/internal/settings"
	"transdict/internal/translate"
	"transdict/internal/tts"
)

// Types lists the services a category offers, for the settings UI. The list
// comes from the provider packages' registrations, so it cannot drift.
func Types(category string) []settings.ServiceType {
	switch category {
	case settings.CatOCR:
		return ocr.Types()
	case settings.CatTranslate:
		return translate.Types()
	case settings.CatDict:
		return dict.Types()
	case settings.CatTTS:
		return tts.Types()
	}
	return nil
}

func MetaOf(category, kind string) (settings.ServiceType, bool) {
	for _, t := range Types(category) {
		if t.Kind == kind {
			return t, true
		}
	}
	return settings.ServiceType{}, false
}

// selection resolves a context's checked providers against the ids the config
// actually has. A file from an older build can name services that were renamed
// or never offered, and a selection that matches nothing has to mean the same
// thing as an empty one — "everything enabled" — rather than "run nothing".
func selection(cfg settings.Config, context string) []string {
	ids := cfg.Selected(context)
	if len(ids) == 0 {
		return nil
	}
	known := map[string]bool{}
	for _, category := range []string{settings.CatOCR, settings.CatTranslate, settings.CatDict, settings.CatTTS} {
		for _, p := range cfg.List(category) {
			known[p.ID] = true
		}
	}
	var out []string
	for _, id := range ids {
		if known[id] {
			out = append(out, id)
		}
	}
	return out
}

// serviceReady reports whether a service has what it needs to answer — a key, a
// folder, a model.
func serviceReady(category string, p settings.Provider) bool {
	switch category {
	case settings.CatOCR:
		return ocr.Ready(p)
	case settings.CatTranslate:
		return translate.Ready(p)
	case settings.CatDict:
		return dict.Ready(p)
	case settings.CatTTS:
		return tts.Ready(p)
	}
	return false
}

// chosen lists what a window picked for one stage, before readiness is considered
// so plan and Skipped start from the same list: a hint that names a service the
// window never asked for blames the user for a setting they did not touch.
//
// The checked list belongs to the window and holds every stage it was ever shown,
// so it says nothing about a stage it does not carry. 截图 OCR ticks the recognisers
// and nothing else: reading that as "translate with nobody" would leave the panel
// with the original text and no translation, and 朗读 would find no voice on any
// window, because no context lists one. A stage the window expressed no preference
// about runs every enabled service of it, exactly as an empty list does.
func chosen(cfg settings.Config, context, category string) []settings.Provider {
	enabled := map[string]settings.Provider{}
	var all []settings.Provider
	for _, p := range cfg.List(category) {
		// 始终关闭 is EasyDict's usage status for a service the user keeps in the
		// list but never wants queried automatically. An explicit API call still
		// names its kind and bypasses this.
		if !p.Enabled || p.Get(settings.FieldUsageStatus) == settings.UsageAlwaysOff {
			continue
		}
		enabled[p.ID] = p
		all = append(all, p)
	}
	var picked []settings.Provider
	for _, id := range selection(cfg, context) {
		if p, ok := enabled[id]; ok {
			picked = append(picked, p)
			delete(enabled, id)
		}
	}
	if len(picked) > 0 {
		// 始终开启 joins the window's list even when this window never ticked
		// it, which is the point of the setting.
		seen := make(map[string]bool, len(picked))
		for _, p := range picked {
			seen[p.ID] = true
		}
		for _, p := range all {
			if p.Get(settings.FieldUsageStatus) == settings.UsageAlwaysOn && !seen[p.ID] {
				picked = append(picked, p)
			}
		}
		return picked
	}
	return all
}

// plan picks the providers a context runs. An explicit selection wins and sets
// the display order; otherwise every enabled and configured provider of that
// category runs.
func plan(cfg settings.Config, context, category string) []settings.Provider {
	var out []settings.Provider
	for _, p := range chosen(cfg, context, category) {
		if serviceReady(category, p) {
			out = append(out, p)
		}
	}
	return out
}

// pickKind is the one provider an API caller named. The caller asked for a
// specific service, so the per-window checkboxes do not apply; a kind that is
// missing or not configured answers nothing, which the HTTP layer reports as an
// unsupported service rather than as an empty translation.
func pickKind(cfg settings.Config, category, kind string) []settings.Provider {
	for _, p := range cfg.List(category) {
		if p.Kind != kind {
			continue
		}
		if p.Enabled && serviceReady(category, p) {
			return []settings.Provider{p}
		}
		return nil
	}
	return nil
}

// declares reports whether a window runs a stage at all. 翻译并替换 shows a
// single line of translation and 鼠标取词 wants a dictionary entry, so letting every
// context drive every stage spends requests on results the window cannot show —
// and a paragraph of OCR text is not a word a dictionary can look up.
func declares(context, category string) bool {
	for _, c := range settings.CategoryOf(context) {
		if c == category {
			return true
		}
	}
	return false
}

// Skipped names the services a context asked for but cannot run, so the UI can
// explain why a result is missing rather than showing nothing.
func Skipped(cfg settings.Config, context, category string) []string {
	var names []string
	for _, p := range chosen(cfg, context, category) {
		// A kind this build never registered has no key for anyone to enter, so
		// naming it would blame the user for a service we do not ship here.
		if _, ok := MetaOf(category, p.Kind); !ok {
			continue
		}
		if !serviceReady(category, p) {
			names = append(names, p.Label)
		}
	}
	return names
}

// Prune drops providers whose kind no package registered in this build, and the
// per-context checked-list entries that named them. Such rows survive in a file
// written by another platform or an older version, and one that can never turn
// ready is worse than absent: 服务设置 would show a switch that does nothing.
func Prune(c *settings.Config) int {
	var gone []string
	keep := func(list []settings.Provider, category string) []settings.Provider {
		out := list[:0]
		for _, p := range list {
			if _, ok := MetaOf(category, p.Kind); ok {
				out = append(out, p)
				continue
			}
			gone = append(gone, p.ID)
		}
		return out
	}
	c.OCR = keep(c.OCR, settings.CatOCR)
	c.Translate = keep(c.Translate, settings.CatTranslate)
	c.Dict = keep(c.Dict, settings.CatDict)
	c.TTS = keep(c.TTS, settings.CatTTS)
	if len(gone) == 0 {
		return 0
	}
	dropped := map[string]bool{}
	for _, id := range gone {
		dropped[id] = true
	}
	for context, ids := range c.Selections {
		if len(ids) == 0 {
			continue
		}
		kept := ids[:0]
		for _, id := range ids {
			if !dropped[id] {
				kept = append(kept, id)
			}
		}
		c.Selections[context] = kept
	}
	return len(gone)
}

// find locates a configured provider by id across every category.
func find(cfg settings.Config, id string) (settings.Provider, bool) {
	for _, category := range []string{settings.CatOCR, settings.CatTranslate, settings.CatDict, settings.CatTTS} {
		for _, p := range cfg.List(category) {
			if p.ID == id {
				return p, true
			}
		}
	}
	return settings.Provider{}, false
}

// Find is the exported form for the settings UI.
func Find(cfg settings.Config, id string) (settings.Provider, bool) { return find(cfg, id) }
