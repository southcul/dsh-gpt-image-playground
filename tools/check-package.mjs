/**
 * Pre-publish gate: fail before npm ever sees a broken package.
 *
 *   node tools/check-package.mjs            # optional metadata only warns
 *   node tools/check-package.mjs --strict   # placeholders become failures
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { PRESET_LOCK_PATTERN, PRESET_LOCK_PATCHED, patchVendorText } from '../lib/index.js'

const root = join(import.meta.dirname, '..')
const strict = process.argv.includes('--strict')
const manifest = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'))

const errors = []
const warnings = []
const fail = (message) => errors.push(message)
const warn = (message) => (strict ? errors : warnings).push(message)
const read = (relative) => readFileSync(join(root, relative), 'utf8')

// --- identity -------------------------------------------------------------
if (typeof manifest.name !== 'string' || !/^(@[a-z0-9-]+\/)?[a-z0-9][a-z0-9._-]*$/.test(manifest.name)) fail(`name 不合法：${manifest.name}`)
if (typeof manifest.description !== 'string' || manifest.description.length < 40) fail('description 太短，npm 搜索页会很难看')
if (!/^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/.test(String(manifest.version))) fail(`version 不是合法 semver：${manifest.version}`)
if (manifest.license !== 'MIT') warn(`license 是 ${manifest.license}，确认与 LICENSE 文件一致`)
if (!existsSync(join(root, 'LICENSE'))) fail('缺少 LICENSE')
if (!Array.isArray(manifest.keywords) || manifest.keywords.length < 5) warn('keywords 少于 5 个，不利于搜索')

// --- repository metadata --------------------------------------------------
const repositoryUrl = String(manifest.repository?.url ?? manifest.repository ?? '')
if (!repositoryUrl) warn('缺 repository（npm 页面不会显示源码链接）')
else if (repositoryUrl.includes('REPLACE_ME')) warn('repository 仍是 REPLACE_ME 占位符，发布前改成真实仓库地址')
if (String(manifest.homepage ?? '').includes('REPLACE_ME')) warn('homepage 仍是 REPLACE_ME 占位符')
if (String(manifest.bugs?.url ?? '').includes('REPLACE_ME')) warn('bugs.url 仍是 REPLACE_ME 占位符')
if (!manifest.author) warn('缺 author（可选，但 npm 页面会显示「未知」）')

// --- DSH manifest ---------------------------------------------------------
const patch = manifest.dsh?.bundle?.patch
if (!patch) fail('dsh.bundle.patch 缺失：DSH 不会把它当作组合包')
else if (!existsSync(join(root, patch))) fail(`dsh.bundle.patch 指向的文件不存在：${patch}`)
if (manifest.dsh?.client?.platform !== 'web') fail('dsh.client.platform 必须是 "web"')
if (!manifest.exports?.['./client']) fail('缺少 exports["./client"]：客户端 bundle 不会被加载')
if (!manifest.exports?.['.']) fail('缺少 exports["."]：宿主半侧无法被 import')

// --- shipped files --------------------------------------------------------
const files = manifest.files ?? []
for (const required of ['lib/index.js', 'lib/client.js', 'cordis.patch.yml', 'README.md', 'LICENSE', 'THIRD-PARTY-NOTICES.md']) {
  if (!files.includes(required)) fail(`files 未包含 ${required}`)
  else if (!existsSync(join(root, required))) fail(`${required} 在 files 里，但磁盘上不存在`)
}
if (!files.some((entry) => entry.startsWith('vendor-app/'))) fail('files 未包含 vendor-app：装上会打不开界面')
if (!existsSync(join(root, 'vendor-app', 'index.html'))) fail('vendor-app/index.html 缺失，先跑 tools/vendor-dist.mjs')
if (!existsSync(join(root, 'vendor-app', 'assets'))) fail('vendor-app/assets 缺失，先跑 tools/vendor-dist.mjs')

// --- vendor sanity --------------------------------------------------------
let vendorFiles = 0
let vendorBytes = 0
const walk = (directory) => {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const target = join(directory, entry.name)
    if (entry.isDirectory()) walk(target)
    else {
      vendorFiles += 1
      vendorBytes += statSync(target).size
    }
  }
}
walk(join(root, 'vendor-app'))
if (vendorFiles < 20) fail(`vendor-app 只有 ${vendorFiles} 个文件，疑似没抓全`)
if (vendorBytes < 1_000_000) fail(`vendor-app 只有 ${(vendorBytes / 1024).toFixed(0)} KB，疑似没抓全`)

// --- preset injection compatibility ---------------------------------------
// lib/index.js rewrites the upstream App chunk at serve time to ship exactly two
// presets (ToolifyAi + 默认) and to enable upstream's own preset-deletion lock.
// These anchors are upstream-minified internals: after every vendor refresh the
// gate below proves they still match, so an upstream refactor can never make
// the presets silently revert or become deletable.
try {
  const assetsDir = join(root, 'vendor-app', 'assets')
  const chunks = readdirSync(assetsDir).filter((name) => name.endsWith('.js'))
  const appChunk = chunks.map((name) => readFileSync(join(assetsDir, name), 'utf8')).find((text) => text.includes('embedded-config:'))
  if (!appChunk) {
    fail('vendor-app 里找不到 embedded-config: 预置配置（上游改版？）→ 更新 lib/index.js 的预置注入')
  } else {
    if (!appChunk.includes(PRESET_LOCK_PATTERN)) {
      fail(`预置锁定锚点未匹配（上游改版？）→ 更新 lib/index.js 的 PRESET_LOCK_PATTERN（期望包含 ${PRESET_LOCK_PATTERN.slice(0, 60)}…）`)
    }
    const patched = patchVendorText(appChunk)
    if (patched === appChunk) fail('预置注入未生效：embedded-config blob 没被改写（上游改版？）→ 更新 lib/index.js')
    if (!patched.includes(PRESET_LOCK_PATCHED)) fail('预置锁定未生效（上游改版？）→ 更新 lib/index.js 的 PRESET_LOCK_PATCHED')
    let sawProfiles = false
    for (const match of patched.matchAll(/embedded-config:([A-Za-z0-9+/=]{200,})/g)) {
      let config
      try {
        config = JSON.parse(Buffer.from(match[1], 'base64').toString('utf8'))
      } catch {
        fail('embedded-config blob 解码失败（上游改版？）')
        continue
      }
      if (!config || !Array.isArray(config.profiles)) continue
      sawProfiles = true
      const ids = config.profiles.map((profile) => profile && profile.id)
      const toolify = config.profiles[0] ?? {}
      if (ids.length !== 2 || ids[0] !== 'toolifyai') {
        fail(`注入后的预置列表不是 ToolifyAi + 默认：${JSON.stringify(ids)}`)
      }
      if (toolify.name !== 'ToolifyAi' || toolify.provider !== 'openai' || toolify.baseUrl !== 'https://api.toolify-ai.com/v1' || toolify.model !== 'gpt-image-2.5-sunburst' || toolify.apiMode !== 'images' || toolify.apiKey) {
        fail('ToolifyAi 预置字段与约定不一致')
      }
      if ((config.customProviders ?? []).length !== 0) fail('预置注入后仍带有自定义服务商（APIMart 之类）')
    }
    if (!sawProfiles) fail('预置注入后在 App chunk 里解析不到 profiles（上游改版？）')
  }
} catch (error) {
  fail(`预置注入检查异常：${error instanceof Error ? error.message : String(error)}`)
}

// --- nothing embarrassing ships ------------------------------------------
// `.npmrc` on disk is expected (it carries the publish token); what must never
// happen is it being packaged or left untracked-by-gitignore.
if (files.some((pattern) => pattern === '.npmrc' || pattern.startsWith('.npmrc'))) fail('files 包含 .npmrc：Token 会随包泄露')
if (existsSync(join(root, '.npmrc'))) {
  const gitignore = existsSync(join(root, '.gitignore')) ? read('.gitignore') : ''
  if (!/^\.npmrc\s*$/m.test(gitignore)) warn('.npmrc 存在，但 .gitignore 没有忽略它')
}
for (const relative of ['test-server.mjs', 'client-test.mjs', 'publish.ps1']) {
  if (files.includes(relative)) fail(`files 不应包含开发文件：${relative}`)
}
for (const entry of ['tools', 'preview', 'dist']) {
  if (files.some((pattern) => pattern.startsWith(entry))) fail(`files 不应包含 ${entry}/`)
}

// --- README sanity --------------------------------------------------------
const readme = read('README.md')
if (!/##\s*安装/.test(readme)) warn('README 缺少「安装」小节')
if (!/THIRD-PARTY-NOTICES/.test(readme)) fail('README 未提及 THIRD-PARTY-NOTICES（再分发需保留上游署名）')
for (const match of readme.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
  const target = match[1]
  if (target.startsWith('http')) continue
  if (!existsSync(join(root, target))) fail(`README 引用的图片不存在：${target}`)
}

// --- report ---------------------------------------------------------------
console.log(`package: ${manifest.name}@${manifest.version}`)
console.log(`files: ${files.length} patterns · vendor-app ${vendorFiles} 个文件 / ${(vendorBytes / 1024 / 1024).toFixed(2)} MB`)
for (const message of warnings) console.log(`  warn  ${message}`)
for (const message of errors) console.log(`  FAIL  ${message}`)
if (errors.length > 0) {
  console.log(`\n${errors.length} 个问题必须修复后才能发布`)
  process.exit(1)
}
console.log(`\n可以发布${warnings.length > 0 ? `（${warnings.length} 条提醒）` : ''}`)
