// A local package run copies build/darwin/Info.plist verbatim, so an app built
// with APP_VERSION=0.1.16 still advertises 0.1.0 in Finder and the Applications
// view unless CI's stamp-version.mjs has rewritten the tracked plist first.
// Set the two version keys in the bundle's own copy so it reports the build it
// actually is.
import { readFileSync, writeFileSync } from 'node:fs'

const SEMVER_RE = /^[0-9]+\.[0-9]+\.[0-9]+([-.+][0-9A-Za-z.-]+)?$/

const [plist, version] = process.argv.slice(2)
if (!plist || !version || !SEMVER_RE.test(version)) {
  console.error(
    `usage: node build/stamp-bundle-version.mjs <Info.plist> <x.y.z> (got plist=${plist ?? ''}, version=${version ?? ''})`,
  )
  process.exit(1)
}

let text = readFileSync(plist, 'utf8')
for (const key of ['CFBundleVersion', 'CFBundleShortVersionString']) {
  const re = new RegExp(`(<key>${key}</key>\\s*<string>)[^<]*(</string>)`)
  if (!re.test(text)) {
    console.error(`${plist}: missing ${key}`)
    process.exit(1)
  }
  text = text.replace(re, `$1${version}$2`)
}
writeFileSync(plist, text)
