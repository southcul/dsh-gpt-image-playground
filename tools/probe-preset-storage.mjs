/**
 * Dump how the app persists the preset profiles in localStorage.
 *
 *   node tools/probe-preset-storage.mjs
 */
import { createRequire } from 'node:module'

const require = createRequire('C:/Users/Lenovo/.dsh/profiles/desktop/package.json')
const puppeteer = require('puppeteer-core')

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--no-sandbox', '--disable-gpu'],
})
const page = await browser.newPage()
await page.goto('http://127.0.0.1:4518/', { waitUntil: 'networkidle2', timeout: 60_000 }).catch(() => {})
await page.waitForFunction(() => {
  const f = document.querySelector('iframe')
  return f && f.contentDocument && f.contentDocument.querySelector('button[aria-label="设置"], button[aria-label="Settings"]')
}, { timeout: 40_000 })
await new Promise((r) => setTimeout(r, 2500))

const report = await page.evaluate(() => {
  const frame = document.querySelector('iframe')
  const raw = frame.contentWindow.localStorage.getItem('gpt-image-playground')
  if (!raw) return { raw: null }
  const data = JSON.parse(raw)
  const state = data.state ?? {}
  const settings = state.settings ?? {}
  return {
    version: data.version,
    topKeys: Object.keys(state).slice(0, 40),
    profileOrder: (settings.profiles ?? []).map((p) => ({ id: p.id, name: p.name, provider: p.provider, baseUrl: p.baseUrl, model: p.model, apiMode: p.apiMode, isDefault: p.isDefault, hasApiKey: Boolean(p.apiKey) })),
    activeProfileId: settings.activeProfileId,
    previousPresetConfig: state.previousPresetConfig ? { profiles: (state.previousPresetConfig.profiles ?? []).map((p) => p.id) } : null,
    dismissedPresetProfileIds: state.dismissedPresetProfileIds,
    dismissedPresetProviderIds: state.dismissedPresetProviderIds,
    presetProfileFields: settings.presetProfileFields ? Object.keys(settings.presetProfileFields) : null,
  }
})
console.log(JSON.stringify(report, null, 1))
await browser.close()
