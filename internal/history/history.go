// Package history stores past queries. A single JSON file with a bounded
// window keeps the dependency list empty and the store readable by the user,
// which matters more here than the query power a SQLite index would add: the
// list is searched in memory and even 5 years of daily use stays small.
package history

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"transdict/internal/appdir"
	"transdict/internal/l10n"
)

// MaxEntries bounds the file. Easydict caps its table too; older rows are
// dropped oldest-first so recency always survives.
const MaxEntries = 5000

// Export formats. Anything else falls back to Markdown, which is the shape a
// translation log is most useful in.
const (
	FormatMarkdown = "markdown"
	FormatJSON     = "json"
	FormatCSV      = "csv"
)

// Filter narrows 历史. Needle matches loosely — source, answer, or any service
// name — while Service is the exact one a dropdown offered.
type Filter struct {
	Needle    string
	Favorites bool
	Service   string
}

type Entry struct {
	ID         string   `json:"id"`
	Kind       string   `json:"kind"`
	Context    string   `json:"context"`
	Source     string   `json:"source"`
	Detected   string   `json:"detected,omitempty"`
	Target     string   `json:"target,omitempty"`
	TargetLang string   `json:"targetLang,omitempty"`
	Services   []string `json:"services,omitempty"`
	Image      string   `json:"image,omitempty"`
	Favorite   bool     `json:"favorite"`
	CreatedAt  int64    `json:"createdAt"`
	ElapsedMs  int64    `json:"elapsedMs,omitempty"`
}

func (e Entry) Time() time.Time { return time.Unix(e.CreatedAt, 0) }

// Store is safe for concurrent use; every mutation persists synchronously so a
// crash cannot lose the query the user just saw.
type Store struct {
	mu      sync.Mutex
	path    string
	entries []Entry
}

func NewStore() (*Store, error) {
	dir, err := appdir.Root()
	if err != nil {
		return nil, err
	}
	s := &Store{path: filepath.Join(dir, "history.json")}
	return s, s.load()
}

func (s *Store) load() error {
	data, err := os.ReadFile(s.path)
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	return json.Unmarshal(data, &s.entries)
}

func (s *Store) writeLocked(entries []Entry) error {
	data, err := json.MarshalIndent(entries, "", " ")
	if err != nil {
		return err
	}
	tmp := s.path + ".tmp"
	if err := os.WriteFile(tmp, data, 0o600); err != nil {
		return err
	}
	return os.Rename(tmp, s.path)
}

// trimEntries enforces the MaxEntries ceiling by dropping the oldest
// non-favorite rows first. Favorites are never silently evicted when the log
// wraps around.
func trimEntries(entries []Entry, max int) []Entry {
	if max <= 0 || len(entries) <= max {
		return entries
	}
	excess := len(entries) - max
	out := make([]Entry, 0, len(entries)-excess)
	for _, e := range entries {
		if excess > 0 && !e.Favorite {
			excess--
			continue
		}
		out = append(out, e)
	}
	return out
}

func cloneEntries(in []Entry) []Entry {
	out := make([]Entry, len(in))
	for i, e := range in {
		if e.Services != nil {
			e.Services = append([]string(nil), e.Services...)
		}
		out[i] = e
	}
	return out
}

// Put adds an entry, replacing any earlier one with the same id so a retry
// updates the row instead of duplicating it.
func (s *Store) Put(e Entry) error {
	if strings.TrimSpace(e.Source) == "" {
		return nil
	}
	if e.CreatedAt == 0 {
		e.CreatedAt = time.Now().Unix()
	}
	if e.Services != nil {
		e.Services = append([]string(nil), e.Services...)
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	next := cloneEntries(s.entries)
	idx := -1
	for i := range next {
		if next[i].ID == e.ID && e.ID != "" {
			idx = i
			break
		}
	}
	if idx >= 0 {
		e.Favorite = next[idx].Favorite || e.Favorite
		next[idx] = e
	} else {
		next = append(next, e)
		next = trimEntries(next, MaxEntries)
	}
	if err := s.writeLocked(next); err != nil {
		return err
	}
	s.entries = next
	return nil
}

// List returns the newest first.
func (s *Store) List(f Filter, limit int) []Entry {
	s.mu.Lock()
	defer s.mu.Unlock()

	needle := strings.ToLower(strings.TrimSpace(f.Needle))
	service := strings.TrimSpace(f.Service)
	out := make([]Entry, 0, len(s.entries))
	for _, e := range s.entries {
		if f.Favorites && !e.Favorite {
			continue
		}
		if service != "" && !carries(e, service) {
			continue
		}
		if needle != "" && !matches(e, needle) {
			continue
		}
		if e.Services != nil {
			e.Services = append([]string(nil), e.Services...)
		}
		out = append(out, e)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].CreatedAt > out[j].CreatedAt })
	if limit > 0 && len(out) > limit {
		out = out[:limit]
	}
	return out
}

// Services lists every name the log records, each with how many rows it produced,
// so the dropdown can offer a filter that actually matches something. A service
// that has since been deleted keeps its rows, and its name still filters them.
func (s *Store) Services() []ServiceCount {
	s.mu.Lock()
	defer s.mu.Unlock()

	counts := map[string]int{}
	for _, e := range s.entries {
		for _, name := range e.Services {
			counts[name]++
		}
	}
	out := make([]ServiceCount, 0, len(counts))
	for name, n := range counts {
		out = append(out, ServiceCount{Name: name, Entries: n})
	}
	// Most used first; the name breaks ties so the list is stable across calls.
	sort.Slice(out, func(i, j int) bool {
		if out[i].Entries != out[j].Entries {
			return out[i].Entries > out[j].Entries
		}
		return out[i].Name < out[j].Name
	})
	return out
}

// ServiceCount is one entry of Services(). Name is what the rows hold and what
// a filter has to match; Label is the same words in the interface language, for
// display. Keeping both means an English UI can still filter a log recorded in
// Chinese.
type ServiceCount struct {
	Name    string `json:"name"`
	Label   string `json:"label"`
	Entries int    `json:"entries"`
}

func carries(e Entry, service string) bool {
	for _, name := range e.Services {
		if name == service {
			return true
		}
	}
	return false
}

func matches(e Entry, needle string) bool {
	if strings.Contains(strings.ToLower(e.Source), needle) ||
		strings.Contains(strings.ToLower(e.Target), needle) {
		return true
	}
	for _, svc := range e.Services {
		if strings.Contains(strings.ToLower(svc), needle) {
			return true
		}
	}
	return false
}

// Star flips the favorite flag and returns the new value.
func (s *Store) Star(id string) (bool, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	idx := -1
	for i := range s.entries {
		if s.entries[i].ID == id {
			idx = i
			break
		}
	}
	if idx < 0 {
		return false, errors.New("记录不存在")
	}
	next := cloneEntries(s.entries)
	next[idx].Favorite = !next[idx].Favorite
	if err := s.writeLocked(next); err != nil {
		return false, err
	}
	s.entries = next
	return s.entries[idx].Favorite, nil
}

// Favorite is 快捷动作 → 添加到收藏. It stars the newest row holding this text,
// and adds one when the query was never recorded — 记录查询历史 may be off, or
// the answer may still be streaming. It never un-stars: EasyDict's quick action
// only adds, and the 收藏 tab is where a row is dropped.
func (s *Store) Favorite(text, translated, detected, targetLang string) (bool, error) {
	text = strings.TrimSpace(text)
	if text == "" {
		return false, nil
	}
	s.mu.Lock()
	defer s.mu.Unlock()

	// Newest first: the answer on screen belongs to the latest row, not to an
	// older query of the same word.
	for i := len(s.entries) - 1; i >= 0; i-- {
		if s.entries[i].Source != text {
			continue
		}
		if s.entries[i].Favorite {
			return true, nil
		}
		next := cloneEntries(s.entries)
		next[i].Favorite = true
		// A row recorded before its answer arrived (streaming, or a provider the
		// query log dropped) still has an empty translation; the favorite is
		// only worth keeping with the text on screen.
		if next[i].Target == "" {
			next[i].Target = translated
			if next[i].Detected == "" {
				next[i].Detected = detected
			}
			if next[i].TargetLang == "" {
				next[i].TargetLang = targetLang
			}
		}
		if err := s.writeLocked(next); err != nil {
			return false, err
		}
		s.entries = next
		return true, nil
	}

	e := Entry{
		ID:         fmt.Sprintf("favorite-%d", time.Now().UnixNano()),
		Kind:       "favorite",
		Source:     text,
		Detected:   detected,
		Target:     translated,
		TargetLang: targetLang,
		Favorite:   true,
		CreatedAt:  time.Now().Unix(),
	}
	next := append(cloneEntries(s.entries), e)
	next = trimEntries(next, MaxEntries)
	if err := s.writeLocked(next); err != nil {
		return false, err
	}
	s.entries = next
	return true, nil
}

func (s *Store) Delete(id string) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	next := make([]Entry, 0, len(s.entries))
	for _, e := range s.entries {
		if e.ID != id {
			if e.Services != nil {
				e.Services = append([]string(nil), e.Services...)
			}
			next = append(next, e)
		}
	}
	if err := s.writeLocked(next); err != nil {
		return err
	}
	s.entries = next
	return nil
}

// Clear drops rows older than days; days <= 0 clears everything but favorites,
// which is what the settings button advertises.
func (s *Store) Clear(days int) (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	before := len(s.entries)
	next := make([]Entry, 0, len(s.entries))
	if days <= 0 {
		for _, e := range s.entries {
			if e.Favorite {
				if e.Services != nil {
					e.Services = append([]string(nil), e.Services...)
				}
				next = append(next, e)
			}
		}
	} else {
		cutoff := time.Now().AddDate(0, 0, -days).Unix()
		for _, e := range s.entries {
			if e.CreatedAt >= cutoff || e.Favorite {
				if e.Services != nil {
					e.Services = append([]string(nil), e.Services...)
				}
				next = append(next, e)
			}
		}
	}
	if err := s.writeLocked(next); err != nil {
		return 0, err
	}
	s.entries = next
	return before - len(s.entries), nil
}

// ClearFavorites drops every starred row. EasyDict's favorites tab clears the
// whole section, unlike the history cleanup that always spares favourites.
func (s *Store) ClearFavorites() (int, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	before := len(s.entries)
	next := make([]Entry, 0, len(s.entries))
	for _, e := range s.entries {
		if !e.Favorite {
			if e.Services != nil {
				e.Services = append([]string(nil), e.Services...)
			}
			next = append(next, e)
		}
	}
	if err := s.writeLocked(next); err != nil {
		return 0, err
	}
	s.entries = next
	return before - len(s.entries), nil
}

// Export renders the filtered log. Markdown reads like a notes page, JSON keeps
// every field a row carries, and CSV is the one a spreadsheet opens without
// asking. The static words are the interface's; the recorded text is left as it
// was answered.
func (s *Store) Export(f Filter, format string) string {
	entries := s.List(f, 0)
	switch format {
	case FormatJSON:
		return exportJSON(entries)
	case FormatCSV:
		return exportCSV(entries)
	default:
		return exportMarkdown(entries)
	}
}

// exportCSV quotes the way RFC 4180 asks: a cell with a comma, quote or newline
// in it becomes a quoted cell with every quote doubled. A translation log is
// full of all three.
func exportCSV(entries []Entry) string {
	rows := [][]string{
		{l10n.T("时间"), l10n.T("原文"), l10n.T("译文"), l10n.T("目标语言"), l10n.T("服务")},
	}
	for _, e := range entries {
		services := append([]string(nil), e.Services...)
		for i, name := range services {
			services[i] = l10n.T(name)
		}
		rows = append(rows, []string{
			e.Time().Format("2006-01-02 15:04:05"), e.Source, e.Target, e.TargetLang,
			strings.Join(services, "、"),
		})
	}
	// Excel guesses the codepage from the bytes when there is no mark in front,
	// and a log of Chinese translations arrives as mojibake.
	var sb strings.Builder
	sb.WriteRune('\uFEFF')
	for _, row := range rows {
		for i, cell := range row {
			if i > 0 {
				sb.WriteByte(',')
			}
			sb.WriteString(csvCell(cell))
		}
		sb.WriteByte('\n')
	}
	return sb.String()
}

func csvCell(s string) string {
	// Neutralize spreadsheet formula injection (Excel/Sheets/Calc interpret
	// cells starting with =, +, -, @, tab, or CR as formulas/commands).
	if len(s) > 0 {
		switch s[0] {
		case '=', '+', '-', '@', '\t', '\r':
			s = "'" + s
		}
	}
	if !strings.ContainsAny(s, ",\"\n\r") {
		return s
	}
	return `"` + strings.ReplaceAll(s, `"`, `""`) + `"`
}

func exportJSON(entries []Entry) string {
	if len(entries) == 0 {
		return "[]\n"
	}
	data, err := json.MarshalIndent(entries, "", "  ")
	if err != nil {
		// A row of strings and numbers cannot fail to marshal; the empty array is
		// here so a broken export still opens.
		return "[]\n"
	}
	return string(data) + "\n"
}

func exportMarkdown(entries []Entry) string {
	var sb strings.Builder
	sb.WriteString("# " + l10n.T("Transdict 记录") + "\n\n")
	for _, e := range entries {
		sb.WriteString("## ")
		sb.WriteString(e.Time().Format("2006-01-02 15:04:05"))
		if e.TargetLang != "" {
			sb.WriteString(" · " + e.TargetLang)
		}
		sb.WriteString("\n\n")
		sb.WriteString("> " + strings.ReplaceAll(e.Source, "\n", "\n> ") + "\n\n")
		if e.Target != "" {
			sb.WriteString(e.Target + "\n\n")
		}
		if len(e.Services) > 0 {
			names := append([]string(nil), e.Services...)
			for i, name := range names {
				names[i] = l10n.T(name)
			}
			sb.WriteString(l10n.T("服务") + "：" + strings.Join(names, "、") + "\n\n")
		}
	}
	return sb.String()
}
