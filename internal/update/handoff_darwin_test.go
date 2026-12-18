//go:build darwin

package update

import (
	"strings"
	"testing"
)

func TestDarwinReplacerScriptOrder(t *testing.T) {
	script := replacerScript(4242)

	for _, want := range []string{
		`trap 'rm -f "$0"' EXIT`,
		`while kill -0 4242 2>/dev/null; do sleep 0.2; done`,
		`mv "$staged" "$target"`,
		`rm -rf "$old"`,
		`lsregister -f "$target"`,
		`/usr/bin/open -n "$target"`,
	} {
		if !strings.Contains(script, want) {
			t.Errorf("replacer script missing %q", want)
		}
	}

	// The backup bundle must be removed and LaunchServices refreshed BEFORE
	// launching the swapped app so macOS cannot resolve the old bundle inode.
	mvIdx := strings.Index(script, `if mv "$staged" "$target"; then`)
	rmIdx := strings.Index(script[mvIdx:], `rm -rf "$old"`)
	lsIdx := strings.Index(script[mvIdx:], `lsregister -f "$target"`)
	openIdx := strings.Index(script[mvIdx:], `/usr/bin/open -n "$target"`)
	if rmIdx < 0 || lsIdx < 0 || openIdx < 0 {
		t.Fatalf("expected rm/lsregister/open inside success branch:\n%s", script)
	}
	if !(rmIdx < lsIdx && lsIdx < openIdx) {
		t.Errorf("expected order rm (%d) < lsregister (%d) < open (%d)", rmIdx, lsIdx, openIdx)
	}
}
