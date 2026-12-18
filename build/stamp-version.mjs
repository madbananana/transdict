// Stamp the release version into all packaging metadata files idempotently.
// The Taskfile passes APP_VERSION to the Go binary via -ldflags, while macOS,
// Windows (syso + NSIS), and Linux (nfpm) installers read their own manifests.
// Field-targeted replacements allow re-running with any semver version without
// relying on a hardcoded "0.1.0" placeholder.
import { readFileSync, writeFileSync } from 'node:fs'

const SEMVER_RE = /^([0-9]+\.[0-9]+\.[0-9]+)(?:[-.+][0-9A-Za-z.-]+)?$/

const rawVersion = process.argv[2] ?? ''
const version = rawVersion.replace(/^v/, '')
const match = version.match(SEMVER_RE)
if (!match) {
  console.error(`usage: node build/stamp-version.mjs <x.y.z> (got ${rawVersion})`)
  process.exit(1)
}

// Windows PE FIXEDFILEINFO and NSIS VIProductVersion require pure X.Y.Z numbers
// (prerelease suffixes such as -beta.1 are invalid in 4-part numeric resources).
const numericVersion = match[1]

function replaceOnce(file, text, re, replacement, label) {
  if (!re.test(text)) {
    console.error(`${file}: could not locate ${label}`)
    process.exit(1)
  }
  return text.replace(re, replacement)
}

const targets = [
  {
    file: 'build/config.yml',
    update(text) {
      return replaceOnce(
        'build/config.yml',
        text,
        /^(  version:\s*")[^"]*(")/m,
        `$1${version}$2`,
        'info.version',
      )
    },
  },
  {
    file: 'build/darwin/Info.plist',
    update(text) {
      let out = text
      for (const key of ['CFBundleVersion', 'CFBundleShortVersionString']) {
        out = replaceOnce(
          'build/darwin/Info.plist',
          out,
          new RegExp(`(<key>${key}</key>\\s*<string>)[^<]*(</string>)`),
          `$1${version}$2`,
          key,
        )
      }
      return out
    },
  },
  {
    file: 'build/linux/nfpm/nfpm.yaml',
    update(text) {
      return replaceOnce(
        'build/linux/nfpm/nfpm.yaml',
        text,
        /^(version:\s*")[^"]*(")/m,
        `$1${version}$2`,
        'version',
      )
    },
  },
  {
    file: 'build/windows/info.json',
    update(text) {
      let out = replaceOnce(
        'build/windows/info.json',
        text,
        /("file_version":\s*")[^"]*(")/,
        `$1${numericVersion}$2`,
        'fixed.file_version',
      )
      out = replaceOnce(
        'build/windows/info.json',
        out,
        /("ProductVersion":\s*")[^"]*(")/,
        `$1${version}$2`,
        'info.0409.ProductVersion',
      )
      return out
    },
  },
  {
    file: 'build/windows/nsis/wails_tools.nsh',
    update(text) {
      return replaceOnce(
        'build/windows/nsis/wails_tools.nsh',
        text,
        /(!define\s+INFO_PRODUCTVERSION\s+")[^"]*(")/,
        `$1${numericVersion}$2`,
        'INFO_PRODUCTVERSION',
      )
    },
  },
]

for (const target of targets) {
  const before = readFileSync(target.file, 'utf8')
  const after = target.update(before)
  writeFileSync(target.file, after)
}
