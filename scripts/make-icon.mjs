// Renders shared/marks.ts to PNG: one icon per style for the running app, plus build/icon.png for the installers.
// Run with `npm run icon`. It starts itself a second time inside Electron, which does the drawing.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url))

if (!process.versions.electron) {
  const { MARKS } = await import('../src/shared/marks.ts')
  const { default: electron } = await import('electron')
  const pages = Object.entries(MARKS).map(([id, { background, icon }]) => {
    // A white tile needs a faint edge or it disappears on a light desktop.
    const edge = background === '#ffffff' ? '<rect x="102" y="102" width="820" height="820" rx="183" fill="none" stroke="#000" stroke-opacity=".12" stroke-width="4"/>' : ''
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="100%"><clipPath id="c"><rect x="100" y="100" width="824" height="824" rx="185"/></clipPath><g clip-path="url(#c)"><rect width="1024" height="1024" fill="${background}"/>${icon}</g>${edge}</svg>`
    return [id, svg]
  })
  const { status } = spawnSync(electron, [fileURLToPath(import.meta.url)], { stdio: ['ignore', 'inherit', 'ignore'], timeout: 30_000, env: { ...process.env, DRIFT_ICONS: JSON.stringify(pages) } })
  process.exit(status ?? 1)
}

const { app, BrowserWindow } = await import('electron')
// Electron is only ready once this file has finished loading, so nothing may await it at the top level.
app.whenReady().then(draw).then(() => app.quit(), (error) => {
  console.error(error)
  app.exit(1)
})

async function draw() {
  const window = new BrowserWindow({ show: false, width: 1024, height: 1024, useContentSize: true, transparent: true, frame: false })
  mkdirSync(at('src/main/icons'), { recursive: true })
  mkdirSync(at('build'), { recursive: true })
  await window.loadURL('data:text/html,<canvas></canvas>')
  for (const [id, svg] of JSON.parse(process.env.DRIFT_ICONS)) {
    const render = (size) => window.webContents.executeJavaScript(`(async () => {
      const image = new Image()
      image.src = 'data:image/svg+xml,' + encodeURIComponent(${JSON.stringify(svg.replace('width="100%"', 'width="1024" height="1024"'))})
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = ${size}
      canvas.getContext('2d').drawImage(image, 0, 0, ${size}, ${size})
      return canvas.toDataURL().split(',')[1]
    })()`)
    writeFileSync(at(`src/main/icons/${id}.png`), Buffer.from(await render(512), 'base64'))
    if (id === 'claude') writeFileSync(at('build/icon.png'), Buffer.from(await render(1024), 'base64'))
  }
}
