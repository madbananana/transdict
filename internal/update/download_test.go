package update

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"testing"
)

func TestChooseAssetPicksThePackageForTheOS(t *testing.T) {
	rel := &Release{Assets: []Asset{
		{Name: "transdict.dmg", URL: "https://example.test/a.dmg"},
		{Name: "transdict-amd64-installer.exe", URL: "https://example.test/a.exe"},
		{Name: "transdict.deb", URL: "https://example.test/a.deb"},
		{Name: "transdict-x86_64.AppImage", URL: "https://example.test/a.AppImage"},
		{Name: "notes.txt", URL: "https://example.test/notes.txt"},
	}}
	cases := []struct{ goos, goarch, want string }{
		{"windows", "amd64", "transdict-amd64-installer.exe"},
		{"darwin", "arm64", "transdict.dmg"},
		{"linux", "amd64", "transdict-x86_64.AppImage"},
	}
	for _, c := range cases {
		if got := ChooseAsset(rel, c.goos, c.goarch); got == nil || got.Name != c.want {
			t.Errorf("ChooseAsset(%s/%s) = %+v, want %s", c.goos, c.goarch, got, c.want)
		}
	}
	if got := ChooseAsset(rel, "plan9", "amd64"); got != nil {
		t.Errorf("unsupported OS = %+v, want nil", got)
	}
	if got := ChooseAsset(nil, "linux", "amd64"); got != nil {
		t.Errorf("nil release = %+v, want nil", got)
	}
	// No arm64 package is published, so the installer must not be offered.
	if got := ChooseAsset(rel, "windows", "arm64"); got != nil {
		t.Errorf("arm64 Windows = %+v, want nil", got)
	}
}

func TestDownloadStreamsAndChecksTheSize(t *testing.T) {
	body := []byte("installer-bytes")
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.Header().Set("Content-Length", "15")
		_, _ = w.Write(body)
	}))
	defer srv.Close()

	dir := t.TempDir()
	path := filepath.Join(dir, "update.bin")
	wantDigest := sha256.Sum256(body)
	digest := "sha256:" + hex.EncodeToString(wantDigest[:])
	var lastDone int64
	err := Download(context.Background(), Asset{Name: "update.bin", URL: srv.URL, Size: int64(len(body)), Digest: digest}, path,
		func(done, _ int64) { lastDone = done })
	if err != nil {
		t.Fatalf("Download: %v", err)
	}
	got, err := os.ReadFile(path)
	if err != nil {
		t.Fatalf("ReadFile: %v", err)
	}
	if string(got) != string(body) {
		t.Errorf("download = %q, want %q", got, body)
	}
	if lastDone != int64(len(body)) {
		t.Errorf("progress done = %d, want %d", lastDone, len(body))
	}

	// A truncated transfer must not leave a plausible-looking installer behind.
	err = Download(context.Background(), Asset{URL: srv.URL, Size: int64(len(body)) + 1}, path, nil)
	if err == nil {
		t.Fatal("size mismatch should fail")
	}
	if _, statErr := os.Stat(path); !os.IsNotExist(statErr) {
		t.Error("a rejected download should be removed")
	}

	// A digest mismatch is the case that matters: the bytes arrived intact by
	// size but are not the file the release published.
	bad := "sha256:" + hex.EncodeToString(make([]byte, 32))
	err = Download(context.Background(), Asset{URL: srv.URL, Size: int64(len(body)), Digest: bad}, path, nil)
	if err == nil {
		t.Fatal("a digest mismatch should fail")
	}
	if _, statErr := os.Stat(path); !os.IsNotExist(statErr) {
		t.Error("a digest-mismatch download should be removed")
	}

	// Unsupported or malformed digest format must fail closed.
	err = Download(context.Background(), Asset{URL: srv.URL, Size: int64(len(body)), Digest: "md5:deadbeef"}, path, nil)
	if err == nil {
		t.Fatal("unsupported digest algorithm should fail closed")
	}
}

func TestChooseAssetHandlesUniversalMacOSNames(t *testing.T) {
	rel := &Release{Assets: []Asset{
		{Name: "transdict-macos-universal-arm64-amd64.dmg", URL: "https://example.test/u.dmg"},
	}}
	for _, arch := range []string{"arm64", "amd64"} {
		if got := ChooseAsset(rel, "darwin", arch); got == nil || got.Name != "transdict-macos-universal-arm64-amd64.dmg" {
			t.Errorf("ChooseAsset(darwin/%s) = %+v, want universal dmg", arch, got)
		}
	}
	dual := &Release{Assets: []Asset{
		{Name: "transdict-arm64-amd64.dmg", URL: "https://example.test/d.dmg"},
	}}
	for _, arch := range []string{"arm64", "amd64"} {
		if got := ChooseAsset(dual, "darwin", arch); got == nil {
			t.Errorf("ChooseAsset dual-arch(darwin/%s) = nil", arch)
		}
	}
}

func TestDownloadVerifiesAgainstSiblingSHA256Sums(t *testing.T) {
	body := []byte("universal-dmg-payload")
	sum := sha256.Sum256(body)
	goodHex := hex.EncodeToString(sum[:])

	var sumsBody string
	mux := http.NewServeMux()
	mux.HandleFunc("/transdict.dmg", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write(body)
	})
	mux.HandleFunc("/SHA256SUMS.txt", func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(sumsBody))
	})
	srv := httptest.NewServer(mux)
	defer srv.Close()

	// Wire through Fetch to confirm ChecksumsURL is populated automatically.
	manifestSrv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		_, _ = w.Write([]byte(`{
			"tag_name":"v2.0.0",
			"html_url":"https://example.test/releases/v2.0.0",
			"assets":[
				{"name":"transdict.dmg","browser_download_url":"` + srv.URL + `/transdict.dmg","size":21},
				{"name":"SHA256SUMS.txt","browser_download_url":"` + srv.URL + `/SHA256SUMS.txt"}
			]
		}`))
	}))
	defer manifestSrv.Close()

	rel, err := Fetch(context.Background(), manifestSrv.URL, false)
	if err != nil {
		t.Fatalf("Fetch: %v", err)
	}
	asset := ChooseAsset(rel, "darwin", "arm64")
	if asset == nil || asset.ChecksumsURL == "" {
		t.Fatalf("ChooseAsset did not carry ChecksumsURL: %+v", asset)
	}

	dir := t.TempDir()
	path := filepath.Join(dir, "transdict.dmg")

	// Matching checksum passes.
	sumsBody = goodHex + "  transdict.dmg\n"
	if err := Download(context.Background(), *asset, path, nil); err != nil {
		t.Fatalf("Download with matching SHA256SUMS.txt failed: %v", err)
	}

	// Mismatched checksum fails closed and removes file.
	sumsBody = hex.EncodeToString(make([]byte, 32)) + " *transdict.dmg\n"
	if err := Download(context.Background(), *asset, path, nil); err == nil {
		t.Fatal("Download should fail when SHA256SUMS.txt does not match")
	}
	if _, err := os.Stat(path); !os.IsNotExist(err) {
		t.Error("corrupted file was not removed")
	}

	// Missing asset entry in SHA256SUMS.txt fails closed.
	sumsBody = goodHex + "  other-file.dmg\n"
	if err := Download(context.Background(), *asset, path, nil); err == nil {
		t.Fatal("Download should fail when asset is missing from SHA256SUMS.txt")
	}
}

func TestUpdateEnforcesHTTPSForRemoteHosts(t *testing.T) {
	if _, err := Fetch(context.Background(), "http://example.com/releases.json", false); err == nil {
		t.Error("Fetch accepted remote plain HTTP URL")
	}
	if err := Download(context.Background(), Asset{Name: "a.dmg", URL: "http://example.com/a.dmg"}, filepath.Join(t.TempDir(), "a.dmg"), nil); err == nil {
		t.Error("Download accepted remote plain HTTP URL")
	}

	// Redirect from loopback HTTP to remote plain HTTP must also be blocked.
	redir := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		http.Redirect(w, r, "http://evil.example.com/payload.dmg", http.StatusFound)
	}))
	defer redir.Close()
	if err := Download(context.Background(), Asset{Name: "a.dmg", URL: redir.URL}, filepath.Join(t.TempDir(), "a.dmg"), nil); err == nil {
		t.Error("Download followed redirect to remote plain HTTP URL")
	}
}
