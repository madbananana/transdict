package update

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"hash"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"time"
)

// ChooseAsset picks the file this build can install. The release carries one
// asset per packaging format rather than one per OS, so the choice is by name:
// the installer on Windows, the disk image on macOS, and the portable AppImage
// before the Debian package on Linux because it works on every distribution.
// An architecture with no asset answers nil rather than handing a package the
// CPU cannot run to the installer.
func ChooseAsset(rel *Release, goos, goarch string) *Asset {
	if rel == nil {
		return nil
	}
	var suffixes []string
	switch goos {
	case "windows":
		suffixes = []string{".exe"}
	case "darwin":
		suffixes = []string{".dmg"}
	case "linux":
		suffixes = []string{".appimage", ".deb"}
	default:
		return nil
	}
	for _, suffix := range suffixes {
		for i := range rel.Assets {
			a := &rel.Assets[i]
			name := strings.ToLower(a.Name)
			if !strings.HasSuffix(name, suffix) {
				continue
			}
			// Windows also publishes the bare app next to the installer in some
			// builds; the installer is the one that can replace an install.
			if suffix == ".exe" && !strings.Contains(name, "installer") {
				continue
			}
			if !archFits(name, goarch) {
				continue
			}
			return a
		}
	}
	return nil
}

// archFits mirrors the architecture the filename advertises. A name that says
// nothing about it — or explicitly marks itself universal (or carries both
// arm64 and amd64) — is accepted on every matching architecture.
func archFits(name, goarch string) bool {
	lower := strings.ToLower(name)
	if strings.Contains(lower, "universal") {
		return true
	}
	hasAMD64 := strings.Contains(lower, "amd64") || strings.Contains(lower, "x86_64") || strings.Contains(lower, "x64")
	hasARM64 := strings.Contains(lower, "arm64") || strings.Contains(lower, "aarch64")
	if !hasAMD64 && !hasARM64 {
		return true
	}
	if hasAMD64 && hasARM64 {
		return goarch == "amd64" || goarch == "arm64"
	}
	if hasAMD64 {
		return goarch == "amd64"
	}
	return goarch == "arm64"
}

const checksumsBodyLimit = 256 << 10

func isChecksumsAsset(name string) bool {
	lower := strings.ToLower(filepath.Base(strings.TrimSpace(name)))
	return lower == "sha256sums.txt" || lower == "sha256sums" || lower == "checksums.txt"
}

// DownloadVerified resolves a sibling SHA256SUMS.txt URL from rel if asset has
// neither an inline Digest nor ChecksumsURL, then downloads and verifies asset.
func DownloadVerified(ctx context.Context, rel *Release, asset Asset, path string, progress func(done, total int64)) error {
	if asset.Digest == "" && asset.ChecksumsURL == "" && rel != nil {
		for _, candidate := range rel.Assets {
			if isChecksumsAsset(candidate.Name) && candidate.URL != "" {
				asset.ChecksumsURL = candidate.URL
				break
			}
		}
	}
	return Download(ctx, asset, path, progress)
}

// Download fetches an asset to path. The progress callback is called while the
// bytes arrive, at most a few times a second; total is the release's advertised
// size when the server does not send a length.
func Download(ctx context.Context, asset Asset, path string, progress func(done, total int64)) error {
	if err := validateUpdateURL(asset.URL); err != nil {
		return fmt.Errorf("更新包地址无效：%w", err)
	}
	expectedDigest := strings.TrimSpace(asset.Digest)
	if expectedDigest == "" && strings.TrimSpace(asset.ChecksumsURL) != "" {
		resolved, err := fetchAssetChecksum(ctx, asset.ChecksumsURL, asset.Name)
		if err != nil {
			return fmt.Errorf("获取校验文件失败：%w", err)
		}
		expectedDigest = resolved
	}

	req, err := http.NewRequestWithContext(ctx, http.MethodGet, asset.URL, nil)
	if err != nil {
		return fmt.Errorf("更新包地址无效：%w", err)
	}
	req.Header.Set("User-Agent", "transdict-updater")
	// No client timeout: the context bounds the whole download, and a slow
	// connection in a home network is still a working one. The shared transport
	// keeps the proxy settings.
	client := &http.Client{CheckRedirect: checkRedirectURL}
	resp, err := client.Do(req)
	if err != nil {
		return fmt.Errorf("下载更新失败：%w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return fmt.Errorf("下载更新失败：服务器返回 %d", resp.StatusCode)
	}
	total := resp.ContentLength
	if total <= 0 {
		total = asset.Size
	}

	file, err := os.Create(path)
	if err != nil {
		return fmt.Errorf("无法写入更新包：%w", err)
	}
	sum := sha256.New()
	writer := &progressWriter{w: file, sum: sum, total: total, progress: progress}
	_, copyErr := io.Copy(writer, resp.Body)
	closeErr := file.Close()
	if copyErr != nil {
		os.Remove(path)
		return fmt.Errorf("下载更新中断：%w", copyErr)
	}
	if closeErr != nil {
		os.Remove(path)
		return fmt.Errorf("无法写入更新包：%w", closeErr)
	}
	if asset.Size > 0 && writer.done != asset.Size {
		os.Remove(path)
		return fmt.Errorf("更新包大小不正确：收到 %d 字节，应为 %d", writer.done, asset.Size)
	}
	if err := verifyDigest(expectedDigest, sum); err != nil {
		os.Remove(path)
		return err
	}
	if progress != nil {
		progress(writer.done, max(writer.done, total))
	}
	return nil
}

// verifyDigest compares the download against a sha256:<hex> entry. An empty
// digest skips verification only when neither the manifest nor a sibling
// SHA256SUMS.txt supplied one; any non-empty malformed or unsupported digest
// fails closed.
func verifyDigest(digest string, sum hash.Hash) error {
	want := strings.TrimSpace(digest)
	if want == "" {
		return nil
	}
	algorithm, value, ok := strings.Cut(want, ":")
	if !ok || !strings.EqualFold(algorithm, "sha256") {
		return fmt.Errorf("更新包校验失败：SHA-256 不匹配")
	}
	value = strings.TrimSpace(value)
	if len(value) != sha256.Size*2 {
		return fmt.Errorf("更新包校验失败：SHA-256 不匹配")
	}
	if _, err := hex.DecodeString(value); err != nil {
		return fmt.Errorf("更新包校验失败：SHA-256 不匹配")
	}
	got := hex.EncodeToString(sum.Sum(nil))
	if !strings.EqualFold(got, value) {
		return fmt.Errorf("更新包校验失败：SHA-256 不匹配")
	}
	return nil
}

func fetchAssetChecksum(ctx context.Context, sumsURL, assetName string) (string, error) {
	if err := validateUpdateURL(sumsURL); err != nil {
		return "", err
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, sumsURL, nil)
	if err != nil {
		return "", err
	}
	req.Header.Set("User-Agent", "transdict-updater")
	client := &http.Client{Timeout: checkTimeout, CheckRedirect: checkRedirectURL}
	resp, err := client.Do(req)
	if err != nil {
		return "", err
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("校验文件返回 %d", resp.StatusCode)
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, checksumsBodyLimit))
	if err != nil {
		return "", err
	}
	digest, ok := parseSHA256Sums(string(body), assetName)
	if !ok {
		return "", fmt.Errorf("SHA256SUMS.txt 中未找到 %s 的校验值", filepath.Base(assetName))
	}
	return "sha256:" + digest, nil
}

// parseSHA256Sums extracts the SHA-256 hex digest for assetName from standard
// sha256sum output ("<64-hex>  <filename>" or "<64-hex> *<filename>").
func parseSHA256Sums(content, assetName string) (string, bool) {
	want := filepath.Base(strings.TrimSpace(assetName))
	if want == "" {
		return "", false
	}
	for _, line := range strings.Split(content, "\n") {
		line = strings.TrimSpace(line)
		if line == "" || strings.HasPrefix(line, "#") {
			continue
		}
		fields := strings.Fields(line)
		if len(fields) < 2 {
			continue
		}
		digest := strings.TrimSpace(fields[0])
		if len(digest) != sha256.Size*2 {
			continue
		}
		if _, err := hex.DecodeString(digest); err != nil {
			continue
		}
		file := strings.TrimPrefix(strings.TrimSpace(fields[1]), "*")
		if filepath.Base(file) == want {
			return strings.ToLower(digest), true
		}
	}
	return "", false
}

// progressWriter reports through a callback and throttles it so a fast link
// does not flood the window with one event per buffer. The same bytes feed the
// SHA-256 so verification costs no second read.
type progressWriter struct {
	w        io.Writer
	sum      hash.Hash
	total    int64
	done     int64
	last     time.Time
	progress func(done, total int64)
}

func (p *progressWriter) Write(buf []byte) (int, error) {
	n, err := p.w.Write(buf)
	if n > 0 && p.sum != nil {
		_, _ = p.sum.Write(buf[:n])
	}
	p.done += int64(n)
	if p.progress != nil && (time.Since(p.last) > 150*time.Millisecond || (p.total > 0 && p.done >= p.total)) {
		p.last = time.Now()
		p.progress(p.done, p.total)
	}
	return n, err
}

// SaveDir is where downloads are staged. Old files are removed best-effort: a
// mounted disk image or an installer the user left open must not block the next
// update before it has even started.
func SaveDir() (string, error) {
	root, err := os.UserCacheDir()
	if err != nil {
		return "", fmt.Errorf("无法定位更新缓存目录：%w", err)
	}
	dir := filepath.Join(root, "transdict", "updates")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return "", fmt.Errorf("无法创建更新缓存目录：%w", err)
	}
	if old, err := os.ReadDir(dir); err == nil {
		for _, entry := range old {
			_ = os.Remove(filepath.Join(dir, entry.Name()))
		}
	}
	return dir, nil
}
