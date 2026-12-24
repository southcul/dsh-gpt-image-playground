/**
 * Compare the vendored build with the live upstream build, byte for byte.
 *
 *   node tools/compare-build.mjs
 */
import { createHash } from 'node:crypto'
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

const root = join(import.meta.dirname, '..')
const vendor = join(root, 'vendor-app')
const base = 'https://cooksleep.github.io/gpt_image_playground/'

const digest = (buffer) => createHash('sha256').update(buffer).digest('hex').slice(0, 16)

const html = readFileSync(join(vendor, 'index.html'), 'utf8')
// v0.10 renamed the entry from assets/index-*.js to assets/main-*.js; read it
// from the module script tag instead of assuming a filename pattern.
const entry = /<script[^>]+src="\.\/([^"]+\.js)"/.exec(html)?.[1]
const targets = ['index.html', 'sw.js', entry].filter(Boolean)
let same = 0
let diff = 0

for (const path of targets) {
  const response = await fetch(base + path, { signal: AbortSignal.timeout(30_000) })
  if (!response.ok) {
    console.log(`${path.padEnd(34)} remote HTTP ${response.status}`)
    diff += 1
    continue
  }
  const remote = Buffer.from(await response.arrayBuffer())
  let local
  try {
    local = readFileSync(join(vendor, path))
  } catch {
    console.log(`${path.padEnd(34)} missing locally`)
    diff += 1
    continue
  }
  const match = digest(remote) === digest(local)
  if (match) same += 1
  else diff += 1
  console.log(`${path.padEnd(34)} remote ${digest(remote)} ${remote.length}B | local ${digest(local)} ${local.length}B | ${match ? 'SAME' : 'DIFF'}`)
}

// Every JS/CSS the local build ships should still exist upstream with the same bytes.
const assets = readdirSync(join(vendor, 'assets')).filter((name) => /\.(js|css)$/.test(name))
let assetDiff = []
for (const name of assets) {
  const response = await fetch(`${base}assets/${name}`, { signal: AbortSignal.timeout(30_000) })
  if (!response.ok) {
    assetDiff.push(`${name} (HTTP ${response.status})`)
    continue
  }
  const remote = Buffer.from(await response.arrayBuffer())
  const local = readFileSync(join(vendor, 'assets', name))
  if (digest(remote) !== digest(local)) assetDiff.push(name)
}
console.log(`\nassets checked: ${assets.length} | differing: ${assetDiff.length}`)
if (assetDiff.length > 0) console.log('  ' + assetDiff.join('\n  '))

console.log(`\nverdict: ${diff === 0 && assetDiff.length === 0 ? 'vendored build matches upstream' : 'build differs from upstream'}`)
