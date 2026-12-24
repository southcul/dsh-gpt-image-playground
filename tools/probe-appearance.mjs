/**
 * Dump 设置 → 外观配置 to find the language switch.
 *
 *   node tools/probe-appearance.mjs
 */
import { createRequire } from 'node:module'
import { join } from 'node:path'

const require = createRequire('C:/Users/Lenovo/.dsh/profiles/desktop/package.json')
const puppeteer = require('puppeteer-core')

const url = process.argv.includes('--url') ? process.argv[process.argv.indexOf('--url') + 1] : 'http://127.0.0.1:4518/'

const browser = await puppeteer.launch({
  executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  headless: true,
  args: ['--no-sandbox', '--disable-gpu', '--hide-scrollbars'],
})
const page = await browser.newPage()
await page.setViewport({ width: 1440, height: 900, deviceScaleFactor: 2 })
await page.goto(url, { waitUntil: 'networkidle2', timeout: 60_000 }).catch(() => {})
await page.waitForFunction(() => {
  const f = document.querySelector('iframe')
  return f && f.contentDocument && f.contentDocument.querySelector('button[aria-label="设置"], button[aria-label="Settings"]')
}, { timeout: 40_000 })
await new Promise((r) => setTimeout(r, 1200))
await page.evaluate(() => {
  const doc = document.querySelector('iframe').contentDocument
  const btn = doc.querySelector('button[aria-label="设置"], button[aria-label="Settings"]')
  btn?.click()
})
await new Promise((r) => setTimeout(r, 1200))
await page.evaluate(() => {
  const doc = document.querySelector('iframe').contentDocument
  const tab = [...doc.querySelectorAll('nav button')].find((item) => /外观配置|Appearance/.test((item.textContent || '').trim()))
  tab?.click()
})
await new Promise((r) => setTimeout(r, 1200))
const info = await page.evaluate(() => {
  const doc = document.querySelector('iframe').contentDocument
  const frame = document.querySelector('iframe')
  return {
    lang: frame.contentWindow.navigator.language,
    paneText: (doc.body.innerText || '').replace(/\s+/g, ' ').slice(0, 600),
    selects: [...doc.querySelectorAll('select')].map((s) => [...s.options].map((o) => o.textContent.trim())),
    buttons: [...doc.querySelectorAll('button')].map((b) => (b.textContent || '').trim()).filter((t) => t && t.length < 24),
  }
})
console.log(JSON.stringify(info, null, 1))
await browser.close()
