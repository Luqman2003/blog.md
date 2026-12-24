import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test'

interface Drift {
  app: ElectronApplication
  page: Page
  root: string
  errors: string[]
  file(name: string): string
}

const test = base.extend<{ drift: Drift; seed: Record<string, string> }>({
  seed: [{}, { option: true }],
  drift: async ({ seed }, use) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'drift-e2e-'))
    const root = path.join(dir, 'library')
    if (Object.keys(seed).length) {
      for (const [name, text] of Object.entries(seed)) {
        mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
        writeFileSync(path.join(root, name), text)
      }
    }
    const app = await _electron.launch({
      // Set DRIFT_APP to test a packaged app instead of the source tree.
      ...(process.env.DRIFT_APP ? { executablePath: path.resolve(process.env.DRIFT_APP) } : { args: ['.'] }),
      env: { ...process.env, DRIFT_USER_DATA: path.join(dir, 'data'), DRIFT_LIBRARY: root } as Record<string, string>,
    })
    const page = await app.firstWindow()
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
    await page.waitForSelector('.nav')
    await use({ app, page, root, errors, file: (name) => readFileSync(path.join(root, name), 'utf8') })
    await app.close().catch(() => {})
    expect(errors).toEqual([])
    rmSync(dir, { recursive: true, force: true })
  },
})

const command = (drift: Drift, name: string) =>
  drift.app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0].webContents.send('command', c), name)
const row = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: false })
const editor = (page: Page) => page.locator('.cm-content')
const scrollTo = (page: Page, heading: string) =>
  page.locator('.cm-line', { hasText: heading }).evaluate((line) => line.scrollIntoView({ block: 'start' }))

test('first launch opens a welcome post, rendered', async ({ drift: { page } }) => {
  await expect(page.locator('.title')).toHaveValue('Welcome to Drift')
  await expect(page.locator('.md-h2').first()).toHaveText('Just write')
  await page.waitForTimeout(300)
  await page.screenshot({ path: 'test-results/welcome.png' })
  // The editor only draws what is near the screen, so scroll to things before looking for them.
  await scrollTo(page, 'Lists and tasks')
  await expect(page.locator('.md-checkbox')).toHaveCount(2)
  await page.locator('.page').evaluate((el) => el.scrollTo(0, el.scrollHeight))
  await expect(page.locator('.md-table td').first()).toHaveText('Winter')
  await expect(page.locator('.md-code-header')).toContainText('ts')
  await page.screenshot({ path: 'test-results/welcome-end.png' })
})

test('a new entry saves itself and takes its title as a file name', async ({ drift }) => {
  const { page, root, file } = drift
  await command(drift, 'new')
  await expect(page.locator('.title')).toBeFocused()
  await page.keyboard.type('Snow: day one')
  await page.keyboard.press('Enter')
  await page.keyboard.type('About the cold')
  await page.keyboard.press('Enter')
  await expect(editor(page)).toBeFocused()
  await page.keyboard.type('Hello there')
  await expect.poll(() => existsSync(path.join(root, 'Snow day one.md')) && file('Snow day one.md')).toContain('Hello there')
  expect(file('Snow day one.md')).toContain('title: "Snow: day one"')
  expect(readdirSync(root).filter((n) => n.startsWith('Untitled'))).toEqual([])
})

test('typing right before closing the window is kept', async ({ drift }) => {
  const { page, app, file } = drift
  await editor(page).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('last words')
  await app.close()
  expect(file('Welcome.md')).toContain('last words')
})

test.describe('with files', () => {
  test.use({ seed: { 'one.md': '# One\n\nfirst', 'two.md': 'second', 'posts/deep/three.md': 'third', 'win.md': 'a\r\nb' } })

  test('folders open, and switching files saves the one you left', async ({ drift: { page, file } }) => {
    await row(page, 'posts').click()
    await row(page, 'deep').click()
    await row(page, 'three').click()
    await expect(editor(page)).toHaveText('third')
    await row(page, 'one').click()
    await expect(page.locator('.md-h1')).toHaveText('One')
    await page.locator('.cm-line').last().click()
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await row(page, 'two').click()
    await expect(editor(page)).toHaveText('second')
    expect(file('one.md')).toBe('# One\n\nfirst!')
    expect(file('two.md')).toBe('second')
  })

  test('renaming a folder keeps the open file open and saving', async ({ drift: { page, root, file } }) => {
    await row(page, 'posts').click()
    await row(page, 'deep').click()
    await row(page, 'three').click()
    await row(page, 'posts').focus()
    await page.keyboard.press('F2')
    await page.keyboard.type('essays')
    await page.keyboard.press('Enter')
    await expect(row(page, 'essays')).toBeVisible()
    await editor(page).click()
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await expect.poll(() => file('essays/deep/three.md')).toBe('third!')
    expect(existsSync(path.join(root, 'posts'))).toBe(false)
  })

  test('dragging a file into a folder moves it', async ({ drift: { page, root } }) => {
    await row(page, 'two').dragTo(row(page, 'posts'))
    await expect.poll(() => existsSync(path.join(root, 'posts/two.md'))).toBe(true)
    expect(existsSync(path.join(root, 'two.md'))).toBe(false)
  })

  test('changes from another app appear, and clashes ask first', async ({ drift: { page, root, file } }) => {
    await row(page, 'two').click()
    await expect(editor(page)).toHaveText('second')
    writeFileSync(path.join(root, 'two.md'), 'edited elsewhere')
    await expect(editor(page)).toHaveText('edited elsewhere')
    await editor(page).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' mine')
    writeFileSync(path.join(root, 'two.md'), 'theirs')
    await expect(page.getByRole('alert')).toContainText('Another app changed this file')
    expect(file('two.md')).toBe('theirs')
    await page.getByRole('button', { name: 'Keep mine' }).click()
    await expect.poll(() => file('two.md')).toBe('edited elsewhere mine')
  })

  test('Windows line endings survive an edit', async ({ drift: { page, file } }) => {
    await row(page, 'win').click()
    await editor(page).click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('c')
    await expect.poll(() => file('win.md')).toBe('a\r\nbc')
  })

  test('with deleting off, backspace and undo do nothing', async ({ drift }) => {
    const { page } = drift
    await row(page, 'two').click()
    await editor(page).click()
    await page.keyboard.press('End')
    await command(drift, 'delete-lock')
    await expect(page.locator('.nav')).toContainText('Delete off')
    await page.keyboard.type('s')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('ControlOrMeta+Backspace')
    await page.keyboard.press('ControlOrMeta+z')
    await expect(editor(page)).toHaveText('seconds')
    await command(drift, 'delete-lock')
    await expect(page.locator('.nav')).toContainText('Delete on')
    await page.keyboard.press('Backspace')
    await expect(editor(page)).toHaveText('second')
  })

  test('the window fades while the timer runs', async ({ drift }) => {
    const { page } = drift
    await row(page, 'two').click()
    await command(drift, 'timer')
    await expect(page.locator('.app')).toHaveAttribute('data-quiet', 'true')
    await expect(page.locator('.nav')).toContainText('14:5')
    await page.mouse.move(300, 300)
    await page.mouse.move(320, 320)
    await expect(page.locator('.app')).toHaveAttribute('data-quiet', 'false')
  })
})

test('symbols come back on the line you are editing', async ({ drift: { page } }) => {
  const heading = page.locator('.md-h2').first()
  await heading.click()
  await expect(heading).toHaveText('## Just write')
  await page.locator('.md-h2').nth(1).click()
  await expect(heading).toHaveText('Just write')
})

test('ticking a box changes the file', async ({ drift: { page, file } }) => {
  await scrollTo(page, 'Lists and tasks')
  await page.locator('.md-checkbox').nth(1).click()
  await expect.poll(() => file('Welcome.md')).toContain('- [x] Things to finish')
})

test('every season draws, and the choice is remembered', async ({ drift }) => {
  const { page } = drift
  for (const season of ['winter', 'spring', 'summer', 'autumn']) {
    await command(drift, 'weather')
    await expect(page.locator('.weather')).toHaveAttribute('data-season', season)
    await page.waitForTimeout(season === 'spring' ? 3500 : 300)
    const painted = await page.locator('canvas.weather').evaluate((canvas: HTMLCanvasElement) =>
      canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some((v) => v > 0))
    expect(painted).toBe(true)
    await page.screenshot({ path: `test-results/${season}.png` })
  }
  await command(drift, 'weather')
  await expect(page.locator('.weather')).toHaveCount(0)
  await command(drift, 'scheme')
  await page.screenshot({ path: 'test-results/light.png' })
  expect(await page.evaluate(() => window.drift.getSettings())).toMatchObject({ weather: 'off', scheme: 'light' })
})

test('styles change the page, survive scrolling and are remembered', async ({ drift }) => {
  const { page } = drift
  const look = () => page.locator('.title').evaluate((el) => getComputedStyle(el).fontFamily)
  const seen = [await look()]
  for (const id of ['medium', 'openai']) {
    await command(drift, 'style')
    await expect(page.locator('.app')).toHaveAttribute('data-style', id)
    seen.push(await look())
    for (const scheme of ['light', 'dark']) {
      await command(drift, 'scheme')
      await expect(page.locator('.app')).toHaveAttribute('data-scheme', scheme)
      await page.waitForTimeout(400)
      await page.screenshot({ path: `test-results/${id}-${scheme}.png` })
    }
    await page.locator('.page').evaluate((el) => el.scrollTo(0, 620))
    await page.waitForTimeout(300)
    await page.screenshot({ path: `test-results/${id}-body.png` })
    await page.locator('.page').evaluate((el) => el.scrollTo(0, el.scrollHeight))
    await expect(page.locator('.md-table')).toBeVisible()
    await page.waitForTimeout(200)
    await page.screenshot({ path: `test-results/${id}-end.png` })
    await page.locator('.page').evaluate((el) => el.scrollTo(0, 0))
  }
  expect(new Set(seen).size).toBe(3)
  expect(await page.evaluate(() => window.drift.getSettings())).toMatchObject({ style: 'openai' })
  await command(drift, 'style')
  await expect(page.locator('.app')).toHaveAttribute('data-style', 'claude')
})

test('the app icon and logo follow light and dark', async ({ drift }) => {
  const { app, page } = drift
  // Record what is handed to the Dock or taskbar, which can't be read back.
  await app.evaluate(({ app, BrowserWindow }) => {
    const seen = ((globalThis as Record<string, unknown>).icons = [] as string[])
    const target = process.platform === 'darwin' ? app.dock! : BrowserWindow.getAllWindows()[0]
    const original = target.setIcon.bind(target) as (icon: Electron.NativeImage) => void
    target.setIcon = ((icon: Electron.NativeImage) => {
      seen.push(icon.isEmpty() ? 'empty' : icon.toDataURL())
      original(icon)
    }) as never
  })
  const logo = page.locator('.logo')
  const dark = await logo.innerHTML()
  await command(drift, 'scheme')
  await expect(page.locator('.app')).toHaveAttribute('data-scheme', 'light')
  expect(await logo.innerHTML()).not.toBe(dark)
  await command(drift, 'scheme')
  await expect(page.locator('.app')).toHaveAttribute('data-scheme', 'dark')
  expect(await logo.innerHTML()).toBe(dark)
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as { icons: string[] }).icons.length)).toBe(2)
  const icons = await app.evaluate(() => (globalThis as unknown as { icons: string[] }).icons)
  expect(icons).not.toContain('empty')
  expect(new Set(icons).size).toBe(2)
})
