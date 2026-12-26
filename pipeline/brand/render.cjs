// Refabrique toutes les icônes PNG (web et Android) à partir des SVG de ce dossier.
// Demande Playwright avec Chromium, volontairement absent des dépendances : npx -p playwright node pipeline/brand/render.cjs
const { chromium } = require('playwright')
const { readFileSync } = require('node:fs')
const { join } = require('node:path')

const root = join(__dirname, '../..')
const res = 'android/app/src/main/res'
const jobs = [
  ['icon', 192, 'public/icon-192.png'], ['icon', 512, 'public/icon-512.png'], ['icon', 180, 'public/apple-touch-icon.png'],
  ['icon-maskable', 512, 'public/icon-maskable-512.png'],
]
for (const [density, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  jobs.push(['icon', 48 * k, `${res}/mipmap-${density}/ic_launcher.png`])
  jobs.push(['icon-maskable', 48 * k, `${res}/mipmap-${density}/ic_launcher_round.png`, true])
  jobs.push(['icon-android', 108 * k, `${res}/mipmap-${density}/ic_launcher_foreground.png`])
}
// Écrans de lancement Android : le logo centré sur la nuit du jeu.
for (const [density, w, h] of [['mdpi', 320, 480], ['hdpi', 480, 800], ['xhdpi', 720, 1280], ['xxhdpi', 960, 1600], ['xxxhdpi', 1280, 1920]]) {
  jobs.push(['logo', [w, h], `${res}/drawable-port-${density}/splash.png`], ['logo', density === 'mdpi' ? [480, 320] : [h, w], `${res}/drawable-land-${density}/splash.png`])
}
jobs.push(['logo', [480, 320], `${res}/drawable/splash.png`])

;(async () => {
  const browser = await chromium.launch()
  const page = await browser.newPage()
  for (const [source, size, target, round] of jobs) {
    const [width, height] = Array.isArray(size) ? size : [size, size]
    const src = `data:image/svg+xml;base64,${readFileSync(join(__dirname, `${source}.svg`)).toString('base64')}`
    const logo = Array.isArray(size)
    await page.setViewportSize({ width, height })
    await page.setContent(`<style>body{margin:0;height:100vh;display:grid;place-items:center;background:${logo ? '#0b0420' : 'transparent'}}
      img{display:block;width:${logo ? `${Math.min(width, height) * 0.7}px` : '100vw'};${round ? 'border-radius:50%' : ''}}</style><img src="${src}">`)
    await page.locator('img').evaluate(img => img.decode())
    await page.screenshot({ path: join(root, target), omitBackground: true })
  }
  await browser.close()
})()
