/**
 * Verify the ToolifyAi preset injected into 设置 → API 配置:
 *  - fresh install: only ToolifyAi + 默认 presets, ToolifyAi first, fields match
 *  - existing user: saved list is trimmed to ToolifyAi + 默认 (custom profiles
 *    kept), ToolifyAi first, active profile falls back if it was removed
 *  - both presets cannot be deleted (disabled delete button + data-layer guard)
 *  - removing them from storage is undone on reload
 *
 *   node tools/verify-preset.mjs
 */
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire('C:/Users/Lenovo/.dsh/profiles/desktop/package.json')
const puppeteer = require('puppeteer-core')

const PAGE_URL = process.env.PREVIEW_URL ?? 'http://127.0.0.1:4518/'
const EXE = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
const DEFAULT_ID = 'gpt_image_playground-default-openai'
const REMOVED = ['apimart', 'moyuu-ai', 'jucodex', 'marucode', 'sublyx']

const browser = await puppeteer.launch({
  executablePath: EXE,
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 1100, deviceScaleFactor: 2 })

async function boot() {
  await page.goto(PAGE_URL, { waitUntil: 'networkidle2', timeout: 60_000 }).catch(() => {})
  await page.waitForFunction(() => {
    const f = document.querySelector('iframe')
    return f && f.contentDocument && f.contentDocument.querySelector('button[aria-label="设置"]')
  }, { timeout: 40_000 })
  await new Promise((r) => setTimeout(r, 1400))
  await page.evaluate(() => document.querySelector('iframe').contentDocument.querySelector('button[aria-label="设置"]').click())
  await new Promise((r) => setTimeout(r, 1400))
}

async function openDropdown() {
  await page.evaluate(() => {
    const doc = document.querySelector('iframe').contentDocument
    const sp = [...doc.querySelectorAll('span')].find((s) => (s.textContent || '').trim() === '当前配置')
    const box = sp.parentElement.parentElement
    const inner = box.children[1].querySelector('button') || box.children[1]
    inner.click()
  })
  await new Promise((r) => setTimeout(r, 700))
}

const storage = () => page.evaluate(() => {
  const data = JSON.parse(document.querySelector('iframe').contentWindow.localStorage.getItem('gpt-image-playground'))
  const state = data.state
  return {
    order: state.settings.profiles.map((p) => p.id),
    active: state.settings.activeProfileId,
    profiles: state.settings.profiles.map((p) => ({ id: p.id, name: p.name, provider: p.provider, baseUrl: p.baseUrl, apiKey: p.apiKey, model: p.model, apiMode: p.apiMode, isDefault: p.isDefault })),
    customProviders: (state.settings.customProviders ?? []).map((c) => c.id),
    dismissed: state.dismissedPresetProfileIds,
  }
})

const step = (name, ok, detail) => {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`)
  if (!ok) process.exitCode = 1
}

// ---------------------------------------------------------------- fresh
await boot()
await openDropdown()
const freshRows = await page.evaluate(() => {
  const doc = document.querySelector('iframe').contentDocument
  return [...doc.querySelectorAll('[data-profile-id]')].map((d) => (d.innerText || '').replace(/\s+/g, ' ').trim())
})
console.log('fresh dropdown rows:', freshRows.join(' | '))
step('fresh: exactly ToolifyAi + 默认', freshRows.length === 2 && freshRows[0].startsWith('ToolifyAi') && freshRows[1].startsWith('默认'), freshRows.join(' | '))

const clicked = await page.evaluate(() => {
  const doc = document.querySelector('iframe').contentDocument
  const row = [...doc.querySelectorAll('[data-profile-id]')].find((d) => d.getAttribute('data-profile-id') === 'toolifyai')
  row?.click()
  return Boolean(row)
})
await new Promise((r) => setTimeout(r, 900))
step('clicked the ToolifyAi row', clicked)

const fields = await page.evaluate(() => {
  const doc = document.querySelector('iframe').contentDocument
  const read = (label) => {
    const sp = [...doc.querySelectorAll('span')].find((s) => (s.textContent || '').trim() === label)
    if (!sp) return '<no label>'
    const block = sp.closest('div.block') || sp.parentElement.parentElement
    const input = block.querySelector('input, textarea, select')
    if (input) return input.value
    const ctrl = block.querySelector('div[class*="cursor-pointer"], button')
    return ctrl ? (ctrl.innerText || '').replace(/\s+/g, ' ').trim() : '<no control>'
  }
  return {
    name: read('配置名称'),
    provider: read('服务商类型'),
    apiUrl: read('API URL'),
    apiKey: read('API Key'),
    apiMode: read('API 接口'),
    model: read('模型 ID'),
  }
})
console.log('fields:', JSON.stringify(fields))
step('配置名称 = ToolifyAi', fields.name === 'ToolifyAi', fields.name)
step('服务商类型 = OpenAI 兼容接口', fields.provider === 'OpenAI 兼容接口', fields.provider)
step('API URL = https://api.toolify-ai.com/v1', fields.apiUrl === 'https://api.toolify-ai.com/v1', fields.apiUrl)
step('API Key 为空', fields.apiKey === '', JSON.stringify(fields.apiKey))
step('API 接口 = Images API', fields.apiMode.startsWith('Images API'), fields.apiMode)
step('模型 ID = gpt-image-2.5-sunburst', fields.model === 'gpt-image-2.5-sunburst', fields.model)

const stored = await storage()
const preset = stored.profiles.find((p) => p.id === 'toolifyai')
step('stored: ToolifyAi first, no apiKey, only two presets', stored.order[0] === 'toolifyai' && stored.order.length === 2 && stored.order[1] === DEFAULT_ID && Boolean(preset) && !preset.apiKey, JSON.stringify(preset))

await page.screenshot({ path: join(import.meta.dirname, '..', 'preview', 'shots', 'preset-toolifyai.png') })

// ---------------------------------------------------------- delete locked
await openDropdown()
const locked = await page.evaluate(() => {
  const doc = document.querySelector('iframe').contentDocument
  const result = {}
  for (const id of ['toolifyai', 'gpt_image_playground-default-openai']) {
    const row = doc.querySelector(`[data-profile-id="${id}"]`)
    const btn = row?.querySelector('button[aria-label="预置配置不可删除"]')
    result[id] = Boolean(btn) && (btn.className || '').toString().includes('cursor-not-allowed')
    btn?.click()
  }
  return result
})
await new Promise((r) => setTimeout(r, 500))
const afterClick = await page.evaluate(() => {
  const doc = document.querySelector('iframe').contentDocument
  const data = JSON.parse(doc.defaultView.localStorage.getItem('gpt-image-playground'))
  return {
    confirmDialog: /确定要删除配置|Delete the configuration/.test(doc.body.innerText || ''),
    ids: data.state.settings.profiles.map((p) => p.id),
  }
})
step('both presets show a locked delete button', locked.toolifyai && locked[DEFAULT_ID], JSON.stringify(locked))
step('clicking delete opens no dialog and keeps both presets', !afterClick.confirmDialog && afterClick.ids.length === 2 && afterClick.ids.includes('toolifyai') && afterClick.ids.includes(DEFAULT_ID), afterClick.ids.join(', '))

// ------------------------------------------------- existing user upgrade
await boot()
await page.evaluate((removed) => {
  const frame = document.querySelector('iframe')
  const key = 'gpt-image-playground'
  const data = JSON.parse(frame.contentWindow.localStorage.getItem(key))
  const state = data.state
  const presetShape = state.settings.profiles.find((p) => p.id === 'toolifyai')
  const fallback = state.settings.profiles.find((p) => p.id === 'gpt_image_playground-default-openai')
  const oldOnes = removed.map((id) => ({ ...presetShape, id, name: id }))
  state.settings.profiles = [fallback, ...oldOnes, { id: 'user-own', name: '我的配置', provider: 'openai', baseUrl: 'https://example.com/v1', model: 'gpt-image-2.5-sunburst', apiMode: 'images', apiKey: 'sk-user' }]
  state.settings.customProviders = [{ id: 'custom-apimart', name: 'APIMart' }]
  state.settings.activeProfileId = 'apimart'
  state.previousPresetConfig = { profiles: [fallback, ...oldOnes], customProviders: [{ id: 'custom-apimart', name: 'APIMart' }] }
  state.dismissedPresetProfileIds = ['toolifyai']
  frame.contentWindow.localStorage.setItem(key, JSON.stringify(data))
}, REMOVED)
await boot()
const upgraded = await storage()
step('existing user: other presets removed, user profile kept', upgraded.order.join(',') === `toolifyai,${DEFAULT_ID},user-own` && upgraded.customProviders.length === 0, `${upgraded.order.join(', ')} | providers: ${upgraded.customProviders.join(', ')}`)
step('existing user: ToolifyAi + 默认 restored to front', upgraded.order[0] === 'toolifyai' && upgraded.order[1] === DEFAULT_ID)
step('existing user: active profile falls back to 默认', upgraded.active === DEFAULT_ID, upgraded.active)
step('existing user: user profile untouched', upgraded.profiles.find((p) => p.id === 'user-own')?.apiKey === 'sk-user')

// ------------------------------------------------- remove from storage → restored
await page.evaluate(() => {
  const frame = document.querySelector('iframe')
  const key = 'gpt-image-playground'
  const data = JSON.parse(frame.contentWindow.localStorage.getItem(key))
  data.state.settings.profiles = data.state.settings.profiles.filter((p) => p.id !== 'toolifyai' && p.id !== 'gpt_image_playground-default-openai')
  data.state.dismissedPresetProfileIds = ['toolifyai', 'gpt_image_playground-default-openai']
  frame.contentWindow.localStorage.setItem(key, JSON.stringify(data))
})
await boot()
const restored = await storage()
step('presets removed from storage come back on reload', restored.order[0] === 'toolifyai' && restored.order[1] === DEFAULT_ID, restored.order.slice(0, 3).join(', '))

await browser.close()
console.log(process.exitCode ? '\nRESULT: some checks failed' : '\nRESULT: all preset checks passed')
