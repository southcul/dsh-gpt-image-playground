/**
 * Verify the injected chrome trims in the ENGLISH UI (v0.10+ supports zh/en).
 * Emulates navigator.language = en-US so the app auto-detects English.
 *
 *   node tools/verify-i18n.mjs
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
await page.evaluateOnNewDocument(() => {
  Object.defineProperty(navigator, 'language', { get: () => 'en-US' })
  Object.defineProperty(navigator, 'languages', { get: () => ['en-US', 'en'] })
})
await page.goto(url, { waitUntil: 'networkidle2', timeout: 60_000 }).catch(() => {})
await page.waitForFunction(() => {
  const f = document.querySelector('iframe')
  return f && f.contentDocument && f.contentDocument.querySelector('button[aria-label="Settings"], button[aria-label="设置"]')
}, { timeout: 40_000 })
await new Promise((r) => setTimeout(r, 1500))

const header = await page.evaluate(() => {
  const doc = document.querySelector('iframe').contentDocument
  const probe = (label) => {
    const element = doc.querySelector(`button[aria-label="${label}"], a[aria-label="${label}"]`)
    if (!element) return 'absent'
    return `${doc.defaultView.getComputedStyle(element).display}/${Math.round(element.getBoundingClientRect().width)}px`
  }
  const title = doc.querySelector('header h1 a')
  return {
    install: probe('Install app'),
    download: probe('Download desktop app'),
    guide: probe('Help'),
    settings: `${probe('Settings')} / ${probe('设置')}`,
    titleText: (title?.textContent || doc.querySelector('header h1')?.textContent || '').trim(),
    titleHref: title ? title.getAttribute('href') : null,
    titlePointer: title ? doc.defaultView.getComputedStyle(title).pointerEvents : null,
  }
})

await page.evaluate(() => {
  const doc = document.querySelector('iframe').contentDocument
  doc.querySelector('button[aria-label="Settings"], button[aria-label="设置"]').click()
})
await new Promise((r) => setTimeout(r, 1500))

const dialog = await page.evaluate(() => {
  const doc = document.querySelector('iframe').contentDocument
  const view = doc.defaultView
  const about = [...doc.querySelectorAll('button')].find((item) => (item.textContent || '').trim() === 'About')
  const tip = doc.querySelector('[data-dsh-gipg-tip]')
  const badge = [...doc.querySelectorAll('span')].find((item) => /^v\d+\.\d+\.\d+$/.test((item.textContent || '').trim()) && (item.className || '').toString().includes('font-mono'))
  return {
    aboutFound: Boolean(about),
    aboutDisplay: about ? view.getComputedStyle(about).display : 'absent',
    nav: [...doc.querySelectorAll('nav button')].map((item) => (item.textContent || '').trim()).filter(Boolean),
    tip: tip ? {
      text: tip.innerText.replace(/\s+/g, ' ').trim(),
      href: tip.getAttribute('href'),
      logo: tip.querySelector('img') ? `${Math.round(tip.querySelector('img').getBoundingClientRect().width)}x${Math.round(tip.querySelector('img').getBoundingClientRect().height)}` : 'absent',
      logoLoaded: tip.querySelector('img') ? tip.querySelector('img').naturalWidth > 0 : null,
    } : 'absent',
    badge: badge ? badge.textContent.trim() : null,
  }
})

await page.evaluate(() => {
  const doc = document.querySelector('iframe').contentDocument
  const tab = [...doc.querySelectorAll('nav button')].find((item) => /Preferences/.test((item.textContent || '').trim()))
  tab?.click()
})
await new Promise((r) => setTimeout(r, 1500))
const habits = await page.evaluate(() => {
  const doc = document.querySelector('iframe').contentDocument
  const view = doc.defaultView
  const sections = [...doc.querySelectorAll('section')].map((section) => {
    const heading = section.querySelector('h4, h3')
    return {
      heading: (heading?.textContent || '').trim(),
      display: view.getComputedStyle(section).display,
      marked: section.getAttribute('data-dsh-gipg-update-section'),
    }
  })
  return { sections: sections.map((s) => `${s.heading}:${s.display}${s.marked ? '*' : ''}`) }
})

console.log(JSON.stringify({ header, dialog, habits }, null, 1))
const ok =
  header.install === 'absent' && header.download === 'none/0px' && header.guide === 'none/0px' &&
  header.titleHref === null && header.titlePointer === 'none' &&
  dialog.aboutFound && dialog.aboutDisplay === 'none' &&
  dialog.tip && dialog.tip.href === 'https://api.toolify-ai.com/register?channel=c_surlfqwm' &&
  habits.sections.some((s) => s.startsWith('Updates:none'))
console.log(ok ? 'english UI: trims + hint OK' : 'english UI: CHECK FAILED')
process.exitCode = ok ? 0 : 1
await browser.close()
