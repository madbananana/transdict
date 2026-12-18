package localapi

import (
	"strings"

	"transdict/internal/dict"
)

// DictionaryEntry is Easydict's DictionaryEntry JSON shape, shared by the
// /translate endpoint and the vocabulary notebook writer.
type DictionaryEntry struct {
	Phonetics   []WordPhonetic `json:"phonetics,omitempty"`
	Parts       []WordPart     `json:"parts,omitempty"`
	Exchanges   []WordExchange `json:"exchanges,omitempty"`
	SimpleWords []SimpleWord   `json:"simpleWords,omitempty"`
	Tags        []string       `json:"tags,omitempty"`
	Etymology   string         `json:"etymology,omitempty"`
	Synonyms    []WordPart     `json:"synonyms,omitempty"`
	Antonyms    []WordPart     `json:"antonyms,omitempty"`
	Collocation []WordPart     `json:"collocation,omitempty"`
}

type WordPhonetic struct {
	Word     string `json:"word"`
	Language string `json:"language"`
	Value    string `json:"value,omitempty"`
	SpeakURL string `json:"speakURL,omitempty"`
	Accent   string `json:"accent,omitempty"`
}

type WordPart struct {
	Part  string   `json:"part,omitempty"`
	Means []string `json:"means"`
}

type WordExchange struct {
	Name  string   `json:"name"`
	Words []string `json:"words"`
}

type SimpleWord struct {
	Part  string   `json:"part,omitempty"`
	Word  string   `json:"word"`
	Means []string `json:"means,omitempty"`
}

// DictionaryEntryFrom returns the first structured word entry across results,
// or nil when only plain-text/empty entries exist.
func DictionaryEntryFrom(results []dict.Result) *DictionaryEntry {
	for _, r := range results {
		if r.Error != "" || len(r.Entries) == 0 {
			continue
		}
		entry := DictionaryEntryOf(r.Entries[0])
		if entry.empty() {
			continue
		}
		return entry
	}
	return nil
}

func (d *DictionaryEntry) empty() bool {
	return len(d.Phonetics) == 0 && len(d.Parts) == 0 && len(d.Exchanges) == 0 &&
		len(d.SimpleWords) == 0 && len(d.Tags) == 0
}

// DictionaryEntryOf converts a dict.Entry into Easydict's DictionaryEntry JSON.
func DictionaryEntryOf(e dict.Entry) *DictionaryEntry {
	out := &DictionaryEntry{Tags: e.Exams}
	for _, p := range e.Phonetics {
		if p.Symbol == "" && p.Audio == "" {
			continue
		}
		out.Phonetics = append(out.Phonetics, WordPhonetic{
			Word:     e.Word,
			Language: p.Lang,
			Value:    p.Symbol,
			SpeakURL: p.Audio,
		})
	}
	for _, d := range e.Definitions {
		if len(d.Meanings) == 0 {
			continue
		}
		out.Parts = append(out.Parts, WordPart{Part: d.Pos, Means: d.Meanings})
	}
	out.Exchanges = exchangesOf(e.Exchange)
	return out
}

func exchangesOf(lines []string) []WordExchange {
	var out []WordExchange
	for _, line := range lines {
		name, values, ok := strings.Cut(line, "：")
		if !ok {
			name, values, ok = strings.Cut(line, ":")
		}
		if !ok {
			continue
		}
		var words []string
		for _, w := range strings.FieldsFunc(values, func(r rune) bool {
			return r == ',' || r == '，' || r == '、'
		}) {
			if w = strings.TrimSpace(w); w != "" {
				words = append(words, w)
			}
		}
		if len(words) == 0 {
			continue
		}
		out = append(out, WordExchange{Name: strings.TrimSpace(name), Words: words})
	}
	return out
}
