// Records docs/demo.gif and retakes the README's screenshots by driving the real app
// against a throwaway library. Needs ffmpeg. Run it with `npm run demo`, or add
// `-- gif` or `-- screenshots` for just one of them.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { _electron } from '@playwright/test'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DOCS = path.join(ROOT, 'docs')
const SIZE = { width: 1280, height: 860 }
const wait = (ms) => new Promise((done) => setTimeout(done, ms))

const LIBRARY = {
  'Journal/The long way home.md': '---\ntitle: The long way home\ndescription: Notes from a walk in the snow.\ncategory: Journal\ndate: 2026-12-20\nicon: flake\n---\n\nIt started snowing somewhere around the bridge, so I kept walking.\n\n## What I noticed\n\nSnow makes a city **quieter** than night does. Every sound arrives alone.\n\n- [x] Buy bread\n- [ ] Take the bridge more often\n\n> Go slowly enough and everything is a view.\n',
  'Journal/Sunday.md': '# Sunday\n\nNothing planned, on purpose.\n',
  'Ideas/Small tools.md': '# Small tools\n\nThings that do one job and then get out of the way.\n',
  'Ideas/Letters to send.md': '# Letters to send\n\n- [ ] Grandpa\n- [ ] The bakery\n',
  'Reading list.md': '# Reading list\n\n- [ ] The one about lighthouses\n',
}

const ffmpeg = (...args) => {
  const { status, stderr } = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' })
  if (status !== 0) throw new Error(stderr || 'ffmpeg is needed to make the pictures')
}

/** Opens the app on a temporary library, hands it to `use`, then removes every trace. */
async function withApp(files, settings, use) {
  const dir = mkdtempSync(path.join(tmpdir(), 'blog-demo-'))
  const root = path.join(dir, 'library')
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
    writeFileSync(path.join(root, name), text)
  }
  mkdirSync(path.join(dir, 'data'))
  writeFileSync(path.join(dir, 'data/settings.json'), JSON.stringify({ author: '', scheme: 'dark', style: 'claude', weather: 'winter', ...settings }))
  const app = await _electron.launch({ args: [ROOT], env: { ...process.env, BLOG_USER_DATA: path.join(dir, 'data'), BLOG_LIBRARY: root } })
  try {
    const page = await app.firstWindow()
    await page.waitForSelector('.nav')
    await app.evaluate(({ BrowserWindow }, size) => BrowserWindow.getAllWindows()[0].setContentSize(size.width, size.height), SIZE)
    const command = (name) => app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0].webContents.send('command', c), name)
    await use({ page, command, dir })
  } finally {
    await app.close().catch(() => {})
    rmSync(dir, { recursive: true, force: true })
  }
}

async function demo({ page, command, dir }) {
  await page.getByRole('treeitem', { name: 'The long way home' }).click()
  await wait(1500)

  const frames = []
  const cdp = await page.context().newCDPSession(page)
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    const file = path.join(dir, `${frames.length}.png`)
    writeFileSync(file, Buffer.from(data, 'base64'))
    frames.push({ file, at: metadata.timestamp })
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {})
  })
  await cdp.send('Page.startScreencast', { format: 'png', maxWidth: SIZE.width, maxHeight: SIZE.height })
  const typing = (text) => page.keyboard.type(text, { delay: 38 })

  await wait(1400)
  await command('new')
  await wait(500)
  await typing('First snow')
  await page.keyboard.press('Enter')
  await typing('Fifteen minutes, no backspace.')
  await page.keyboard.press('Enter')
  await wait(200)
  await command('delete-lock')
  await wait(500)
  await command('timer')
  await typing('It came down while nobody was looking. ')
  await typing('By the time I found my boots, the street had **forgotten** its own name.')
  await page.keyboard.press('Enter')
  await page.keyboard.press('Enter')
  await typing('## Keep going')
  await page.keyboard.press('Enter')
  await typing('That is the whole trick.')
  await wait(900)
  await page.mouse.move(700, 500)
  await page.mouse.move(720, 520)
  await command('timer')
  await command('delete-lock')
  await wait(1100)
  await command('sidebar')
  await wait(1000)
  await command('sidebar')
  await wait(1000)
  await command('weather')
  await wait(3200)
  await command('weather')
  await wait(1700)
  await command('weather')
  await wait(1700)
  await page.getByRole('treeitem', { name: 'The long way home' }).click()
  await command('scheme')
  await wait(1500)
  await command('style')
  await wait(1700)
  await command('style')
  await wait(1700)
  await cdp.send('Page.stopScreencast')

  const list = frames.map(({ file, at }, i) => `file '${file}'\nduration ${((frames[i + 1]?.at ?? at + 0.1) - at).toFixed(4)}`)
  writeFileSync(path.join(dir, 'frames.txt'), `${list.join('\n')}\nfile '${frames.at(-1).file}'\n`)
  ffmpeg('-f', 'concat', '-safe', '0', '-i', path.join(dir, 'frames.txt'), '-vf',
    'fps=100/7,scale=1100:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle',
    path.join(DOCS, 'demo.gif'))
  console.log(`demo.gif: ${frames.length} frames, ${(frames.at(-1).at - frames[0].at).toFixed(1)}s`)
}

async function screenshots({ page, command, dir }) {
  const shoot = async (name, settle) => {
    await wait(settle)
    const file = path.join(dir, `${name}.png`)
    await page.screenshot({ path: file })
    ffmpeg('-i', file, '-vf', 'scale=1600:-1:flags=lanczos', path.join(DOCS, `${name}.png`))
  }
  await shoot('winter', 1500)
  for (const season of ['spring', 'summer', 'autumn']) {
    await command('weather')
    await shoot(season, 4000)
  }
  // Past "off" and "auto" and round to winter again.
  for (let i = 0; i < 3; i++) await command('weather')
  await command('scheme')
  for (const style of ['medium', 'openai']) {
    await command('style')
    await shoot(style, 1500)
  }
}

const only = process.argv[2]
if (only !== 'gif') await withApp({}, {}, screenshots)
if (only !== 'screenshots') await withApp(LIBRARY, { expanded: ['Journal', 'Ideas'] }, demo)
