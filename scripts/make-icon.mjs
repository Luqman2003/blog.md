// Renders shared/mark.ts to PNG: the icons for the running app, build/icon.png for Windows and
// build/icon.icon for macOS, which holds both versions so the system can pick one while the app is closed.
// It also writes docs/logo.svg, the logo at the top of the README.
// Run with `npm run icon`. It starts itself a second time inside Electron, which does the drawing.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const at = (path) => fileURLToPath(new URL(`../${path}`, import.meta.url))

if (!process.versions.electron) {
  const { GLYPH, MARKS, TILE } = await import('../src/shared/mark.ts')
  const { default: electron } = await import('electron')
  const shape = Object.entries(TILE).map(([name, value]) => `${name}="${value}"`).join(' ')
  // A white tile needs a faint edge or it disappears on a light desktop.
  const edge = `<rect ${shape} fill="none" stroke="#000" stroke-opacity=".14" stroke-width="8"/>`
  const drawings = Object.entries(MARKS).flatMap(([name, mark]) => Object.entries(mark).map(([scheme, colors]) => [`${name}-${scheme}`, colors]))
  const pages = drawings.map(([id, { tile, glyph }]) => [
    id,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="1024" height="1024"><clipPath id="c"><rect ${shape}/></clipPath><g clip-path="url(#c)"><rect width="1024" height="1024" fill="${tile}"/><path d="${GLYPH}" fill="${glyph}"/>${tile === '#ffffff' ? edge : ''}</g></svg>`,
  ])
  const solid = (hex) => ({ solid: `srgb:${[1, 3, 5].map((i) => (parseInt(hex.slice(i, i + 2), 16) / 255).toFixed(5)).join(',')},1.00000` })
  const fills = (part) => [{ value: solid(MARKS.color.light[part]) }, { appearance: 'dark', value: solid(MARKS.color.dark[part]) }]
  mkdirSync(at('build/icon.icon/Assets'), { recursive: true })
  // macOS cuts the rounded corners itself, so this one fills the whole square.
  writeFileSync(
    at('build/icon.icon/Assets/b.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${TILE.x} ${TILE.y} ${TILE.width} ${TILE.height}" width="1024" height="1024"><path d="${GLYPH}"/></svg>\n`,
  )
  writeFileSync(
    at('build/icon.icon/icon.json'),
    `${JSON.stringify(
      {
        'fill-specializations': fills('tile'),
        groups: [
          {
            layers: [{ name: 'b', 'image-name': 'b.svg', glass: false, 'fill-specializations': fills('glyph') }],
            shadow: { kind: 'none', opacity: 0.5 },
            translucency: { enabled: false, value: 0.5 },
          },
        ],
        'supported-platforms': { squares: ['macOS'] },
      },
      null,
      2,
    )}\n`,
  )
  const { tile, glyph } = MARKS.color.light
  writeFileSync(
    at('docs/logo.svg'),
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${TILE.x} ${TILE.y} ${TILE.width} ${TILE.height}" width="1024" height="1024"><rect ${shape} fill="${tile}"/><path d="${GLYPH}" fill="${glyph}"/></svg>\n`,
  )
  const { status } = spawnSync(electron, [fileURLToPath(import.meta.url)], { stdio: ['ignore', 'inherit', 'ignore'], timeout: 30_000, env: { ...process.env, BLOG_ICONS: JSON.stringify(pages) } })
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
  for (const [id, svg] of JSON.parse(process.env.BLOG_ICONS)) {
    const render = (size) => window.webContents.executeJavaScript(`(async () => {
      const image = new Image()
      image.src = 'data:image/svg+xml,' + encodeURIComponent(${JSON.stringify(svg)})
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = canvas.height = ${size}
      canvas.getContext('2d').drawImage(image, 0, 0, ${size}, ${size})
      return canvas.toDataURL().split(',')[1]
    })()`)
    writeFileSync(at(`src/main/icons/${id}.png`), Buffer.from(await render(512), 'base64'))
    if (id === 'color-light') writeFileSync(at('build/icon.png'), Buffer.from(await render(1024), 'base64'))
  }
}
