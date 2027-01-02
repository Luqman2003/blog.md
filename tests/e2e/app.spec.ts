import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { _electron, expect, test as base, type ElectronApplication, type Page } from '@playwright/test'

interface Blog {
  app: ElectronApplication
  page: Page
  root: string
  errors: string[]
  file(name: string): string
}

const test = base.extend<{ blog: Blog; seed: Record<string, string> }>({
  seed: [{}, { option: true }],
  blog: async ({ seed }, use) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'blog-e2e-'))
    const root = path.join(dir, 'library')
    if (Object.keys(seed).length) {
      for (const [name, text] of Object.entries(seed)) {
        mkdirSync(path.dirname(path.join(root, name)), { recursive: true })
        writeFileSync(path.join(root, name), text)
      }
    }
    const app = await _electron.launch({
      // Set BLOG_APP to test a packaged app instead of the source tree.
      ...(process.env.BLOG_APP ? { executablePath: path.resolve(process.env.BLOG_APP) } : { args: ['.'] }),
      env: { ...process.env, BLOG_USER_DATA: path.join(dir, 'data'), BLOG_LIBRARY: root } as Record<string, string>,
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

const command = (blog: Blog, name: string) =>
  blog.app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0].webContents.send('command', c), name)
const row = (page: Page, name: string) => page.getByRole('treeitem', { name, exact: false })
const editor = (page: Page) => page.locator('.cm-content')
const scrollTo = (page: Page, heading: string) =>
  page.locator('.cm-line', { hasText: heading }).evaluate((line) => line.scrollIntoView({ block: 'start' }))

test('first launch opens a welcome post, rendered', async ({ blog: { page } }) => {
  await expect(page.locator('.title')).toHaveValue('Welcome to blog.md')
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

test('a new entry saves itself and takes its title as a file name', async ({ blog }) => {
  const { page, root, file } = blog
  await command(blog, 'new')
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

test('typing right before closing the window is kept', async ({ blog }) => {
  const { page, app, file } = blog
  await editor(page).click()
  await page.keyboard.press('ControlOrMeta+End')
  await page.keyboard.type('last words')
  await app.close()
  expect(file('Welcome.md')).toContain('last words')
})

test.describe('with files', () => {
  test.use({ seed: { 'one.md': '# One\n\nfirst', 'two.md': 'second', 'posts/deep/three.md': 'third', 'win.md': 'a\r\nb' } })

  test('folders open, and switching files saves the one you left', async ({ blog: { page, file } }) => {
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

  test('renaming a folder keeps the open file open and saving', async ({ blog: { page, root, file } }) => {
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

  test('a file renamed in Finder stays the same post, whatever its title does next', async ({ blog }) => {
    const { page, root, file } = blog
    const names = () => readdirSync(root).filter((name) => /untitled|name|title/i.test(name)).sort()
    await command(blog, 'new')
    await expect(page.locator('.title')).toBeFocused()
    await editor(page).click()
    await page.keyboard.type('before')
    await expect.poll(() => existsSync(path.join(root, 'Untitled.md')) && file('Untitled.md')).toContain('before')
    renameSync(path.join(root, 'Untitled.md'), path.join(root, 'My name.md'))
    await expect(row(page, 'My name')).toHaveAttribute('aria-selected', 'true')
    await page.locator('.title').click()
    await page.keyboard.type('A title')
    await page.keyboard.press('Enter')
    await expect.poll(() => file('My name.md')).toContain('title: A title')
    // Typing straight through a rename, before the app has heard about it.
    await editor(page).click()
    await page.keyboard.press('End')
    await page.keyboard.type(' and')
    renameSync(path.join(root, 'My name.md'), path.join(root, 'posts/My name 2.md'))
    await page.keyboard.type(' after')
    await expect.poll(() => file('posts/My name 2.md')).toContain('before and after')
    await page.waitForTimeout(600)
    expect(names()).toEqual([])
  })

  test('a file named after its title follows it until you name it yourself', async ({ blog }) => {
    const { page, root, file } = blog
    const retitle = async (title: string) => {
      await page.locator('.title').click()
      await page.keyboard.press('ControlOrMeta+a')
      await page.keyboard.type(title)
      await page.keyboard.press('Enter')
    }
    await command(blog, 'new')
    await expect(page.locator('.title')).toBeFocused()
    await retitle('First')
    await expect.poll(() => existsSync(path.join(root, 'First.md'))).toBe(true)
    await retitle('Second')
    await expect.poll(() => existsSync(path.join(root, 'Second.md'))).toBe(true)
    renameSync(path.join(root, 'Second.md'), path.join(root, 'Mine.md'))
    await expect(row(page, 'Mine')).toBeVisible()
    await retitle('Third')
    await expect.poll(() => file('Mine.md')).toContain('title: Third')
    await page.waitForTimeout(500)
    expect(readdirSync(root).filter((name) => /First|Second|Third|Untitled/.test(name))).toEqual([])
  })

  test('a file deleted in Finder asks before coming back', async ({ blog: { page, root, file } }) => {
    await row(page, 'two').click()
    await expect(editor(page)).toHaveText('second')
    rmSync(path.join(root, 'two.md'))
    await expect(page.getByRole('alert')).toContainText('deleted or moved out')
    await editor(page).click()
    await page.keyboard.press('End')
    await page.keyboard.type('!')
    await page.waitForTimeout(600)
    expect(existsSync(path.join(root, 'two.md'))).toBe(false)
    await page.getByRole('button', { name: 'Put it back' }).click()
    await expect.poll(() => existsSync(path.join(root, 'two.md')) && file('two.md')).toBe('second!')
    await expect(page.getByRole('alert')).toHaveCount(0)
    rmSync(path.join(root, 'two.md'))
    await page.getByRole('button', { name: 'Close it' }).click()
    await expect(page.locator('.empty')).toBeVisible()
  })

  test('numbered lists nest as you type, and the file stays plain markdown', async ({ blog: { page, file } }) => {
    await row(page, 'two').click()
    await editor(page).click()
    await page.keyboard.press('ControlOrMeta+a')
    await page.keyboard.type('1. s')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    await page.keyboard.type('asds')
    await page.keyboard.press('Enter')
    await page.keyboard.type('more')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Tab')
    await page.keyboard.type('deep')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.type('dd')
    await expect(page.locator('.md-bullet')).toHaveText(['1.', 'i.', 'ii.', 'a.', '2.'])
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.type('the end')
    await expect.poll(() => file('two.md')).toBe('1. s\n   1. asds\n   2. more\n      1. deep\n2. dd\n\nthe end')
  })

  test('dragging a file into a folder moves it', async ({ blog: { page, root } }) => {
    await row(page, 'two').dragTo(row(page, 'posts'))
    await expect.poll(() => existsSync(path.join(root, 'posts/two.md'))).toBe(true)
    expect(existsSync(path.join(root, 'two.md'))).toBe(false)
  })

  test('changes from another app appear, and clashes ask first', async ({ blog: { page, root, file } }) => {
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

  test('Windows line endings survive an edit', async ({ blog: { page, file } }) => {
    await row(page, 'win').click()
    await editor(page).click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.type('c')
    await expect.poll(() => file('win.md')).toBe('a\r\nbc')
  })

  test('with deleting off, backspace and undo do nothing', async ({ blog }) => {
    const { page } = blog
    await row(page, 'two').click()
    await editor(page).click()
    await page.keyboard.press('End')
    await command(blog, 'delete-lock')
    await expect(page.locator('.nav')).toContainText('Delete off')
    await page.keyboard.type('s')
    await page.keyboard.press('Backspace')
    await page.keyboard.press('ControlOrMeta+Backspace')
    await page.keyboard.press('ControlOrMeta+z')
    await expect(editor(page)).toHaveText('seconds')
    await command(blog, 'delete-lock')
    await expect(page.locator('.nav')).toContainText('Delete on')
    await page.keyboard.press('Backspace')
    await expect(editor(page)).toHaveText('second')
  })

  test('the window fades while the timer runs', async ({ blog }) => {
    const { page } = blog
    await row(page, 'two').click()
    await command(blog, 'timer')
    await expect(page.locator('.app')).toHaveAttribute('data-quiet', 'true')
    await expect(page.locator('.nav')).toContainText('14:5')
    await page.mouse.move(300, 300)
    await page.mouse.move(320, 320)
    await expect(page.locator('.app')).toHaveAttribute('data-quiet', 'false')
  })

  test('the sidebar slides away for a session and comes back after it', async ({ blog }) => {
    const { page } = blog
    const app = page.locator('.app')
    const offCentre = () => page.locator('article').evaluate((el) => {
      const { left, right } = el.getBoundingClientRect()
      return Math.abs((left + right) / 2 - innerWidth / 2)
    })
    await row(page, 'two').click()
    await command(blog, 'timer')
    await expect(app).toHaveAttribute('data-quiet', 'true')
    await expect(app).toHaveAttribute('data-sidebar', 'false')
    // Caught partway, so it glides instead of jumping, then ends in the middle.
    expect(await page.locator('article').evaluate((el) => el.getAnimations().length)).toBe(1)
    await expect.poll(offCentre).toBeLessThan(12)

    // The mouse brings back the controls but leaves the text where it is.
    await page.mouse.move(300, 300)
    await page.mouse.move(320, 320)
    await expect(app).toHaveAttribute('data-quiet', 'false')
    await expect(app).toHaveAttribute('data-sidebar', 'false')
    // Asking for it still works, until things go quiet again.
    await command(blog, 'sidebar')
    await expect(app).toHaveAttribute('data-sidebar', 'true')
    await expect(app).toHaveAttribute('data-sidebar', 'false')

    await command(blog, 'timer')
    await expect(app).toHaveAttribute('data-sidebar', 'true')
    expect(await page.evaluate(() => window.api.getSettings())).toMatchObject({ sidebar: true })

    // Someone who keeps it closed never sees it open.
    await command(blog, 'sidebar')
    await command(blog, 'timer')
    await expect(app).toHaveAttribute('data-quiet', 'true')
    await command(blog, 'timer')
    await expect(app).toHaveAttribute('data-quiet', 'false')
    await expect(app).toHaveAttribute('data-sidebar', 'false')
  })
})

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
/** A real drop of real files, the way Finder or Explorer would do it. */
async function dropFiles({ page }: Blog, files: string[], x: number, y: number): Promise<void> {
  const cdp = await page.context().newCDPSession(page)
  for (const type of ['dragEnter', 'dragOver', 'drop'] as const) {
    await cdp.send('Input.dispatchDragEvent', { type, x, y, data: { items: [], files, dragOperationsMask: 1 } })
    if (type === 'dragOver') await expect(page.locator('.drop-line')).toBeVisible()
  }
  await expect(page.locator('.drop-line')).toBeHidden()
}

test.describe('photos, files and HTML', () => {
  test.use({ seed: {
    'post.md': 'First\n\nLast',
    'folder/other.md': 'hello',
    'html.md': '<div align="center">\n\n# Big *title*\n\n<img src="missing.png" alt="gone" onerror="window.ran=1">\n\n</div>\n\nPress <kbd>K</kbd> for H<sub>2</sub>O\n\n<details onclick="window.ran=1"><summary>More</summary>inside <a href="javascript:window.ran=1">js</a><script>window.ran=1</script><iframe src="https://example.com"></iframe></details>\n\nend',
  } })

  test('any file can be dropped in, and stays attached when the post moves', async ({ blog }) => {
    const { page, root, file } = blog
    const from = path.join(root, '..')
    writeFileSync(path.join(from, 'My photo.png'), PNG)
    writeFileSync(path.join(from, 'paper.pdf'), '%PDF-1.4')
    writeFileSync(path.join(from, 'notes.txt'), 'not to be pasted in')
    await row(page, 'post').click()
    const first = (await page.locator('.cm-line', { hasText: 'First' }).boundingBox())!
    await dropFiles(blog, ['My photo.png', 'paper.pdf', 'notes.txt'].map((name) => path.join(from, name)), first.x + 30, first.y + first.height - 3)
    await expect.poll(() => file('post.md')).toBe('First\n\n![](assets/My-photo.png)\n\n[paper.pdf](assets/paper.pdf)\n\n[notes.txt](assets/notes.txt)\n\nLast')
    const loaded = () => page.locator('.md-figure img').evaluate((img: HTMLImageElement) => img.naturalWidth)
    await expect.poll(loaded).toBe(1)
    await row(page, 'post').dragTo(row(page, 'folder'))
    await expect.poll(() => existsSync(path.join(root, 'folder/post.md')) && file('folder/post.md')).toContain('![](../assets/My-photo.png)')
    await expect.poll(loaded).toBe(1)
    await page.locator('.md-link', { hasText: 'notes.txt' }).click({ modifiers: ['ControlOrMeta'] })
    await expect(editor(page)).toHaveText('not to be pasted in')
  })

  test('a screenshot can be pasted, and a file picked from the "/" menu', async ({ blog: { page, file } }) => {
    await row(page, 'post').click()
    await editor(page).click()
    await page.keyboard.press('ControlOrMeta+End')
    await editor(page).evaluate((el, bytes) => {
      const clipboardData = new DataTransfer()
      clipboardData.items.add(new File([new Uint8Array(bytes)], 'image.png', { type: 'image/png' }))
      el.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
    }, [...PNG])
    await expect.poll(() => file('post.md')).toBe('First\n\nLast\n\n![](assets/image.png)\n\n')
    await expect(page.locator('.md-figure img')).toBeVisible()
    await page.keyboard.type('/')
    await expect(page.getByRole('option')).toHaveCount(11)
    const choosing = page.waitForEvent('filechooser')
    await page.waitForTimeout(150) // The menu ignores Enter for a moment after it opens.
    await page.keyboard.press('Enter')
    await (await choosing).setFiles({ name: 'plan.zip', mimeType: 'application/zip', buffer: Buffer.from('zip') })
    await expect.poll(() => file('post.md')).toContain('![](assets/image.png)\n\n[plan.zip](assets/plan.zip)')
  })

  test('HTML renders, turns back into code to edit, and never runs', async ({ blog }) => {
    const { page, errors } = blog
    await row(page, 'html').click()
    const box = page.locator('.md-html').first()
    await expect(box.locator('h1')).toHaveText('Big title')
    await expect(box).toContainText('Not found: gone')
    await expect(page.locator('kbd')).toHaveText('K')
    await expect(page.locator('sub')).toHaveText('2')
    await page.locator('summary').click()
    await expect(page.locator('details')).toHaveAttribute('open')
    expect(await page.locator('.md-html').evaluateAll((all) => all.map((el) => el.querySelectorAll('script, iframe, [onclick], [onerror], [href]').length))).toEqual([0, 0])
    // With its address taken out there is nothing to follow, so this opens the code like a click anywhere else.
    await page.locator('details a').click({ modifiers: ['ControlOrMeta'] })
    await expect(page.locator('.md-html')).toHaveCount(1)
    await expect(page.locator('.md-html-source').first()).toContainText('<details')
    expect(await page.evaluate(() => 'ran' in window)).toBe(false)

    await box.locator('h1').click()
    await expect(page.locator('.md-html-source').first()).toHaveText('<div align="center">')
    await page.locator('.cm-line', { hasText: 'end' }).click()
    await expect(page.locator('.md-html')).toHaveCount(2)
    // The arrow keys go in as well.
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowUp')
    await expect(page.locator('.md-html')).toHaveCount(1)
    await row(page, 'post').click()
    await expect(editor(page)).toContainText('Last')
    await page.waitForTimeout(300) // Let the last request for the missing picture fail.
    // The missing picture, and the window refusing the handlers, are the point here.
    expect(errors.filter((error) => !/404|inline event handler/.test(error))).toEqual([])
    errors.length = 0
  })

  test('the "/" menu starts an HTML block that renders once you leave it', async ({ blog: { page, file } }) => {
    await row(page, 'post').click()
    await editor(page).click()
    await page.keyboard.press('ControlOrMeta+End')
    await page.keyboard.press('Enter')
    await page.keyboard.press('Enter')
    await page.keyboard.type('/html')
    await expect(page.getByRole('option')).toHaveText([/HTML/])
    await page.waitForTimeout(150)
    await page.keyboard.press('Enter')
    await page.keyboard.type('<b>Bold</b> move')
    await expect(page.locator('.md-html')).toHaveCount(0)
    await expect.poll(() => file('post.md')).toBe('First\n\nLast\n\n<div>\n  <b>Bold</b> move\n</div>')
    await page.locator('.cm-line', { hasText: 'First' }).click()
    await expect(page.locator('.md-html b')).toHaveText('Bold')
    // Anywhere else a slash is a slash.
    await page.keyboard.press('End')
    await page.keyboard.type(' and/or')
    await page.waitForTimeout(200)
    await expect(page.getByRole('option')).toHaveCount(0)
  })
})

test('symbols come back on the line you are editing', async ({ blog: { page } }) => {
  const heading = page.locator('.md-h2').first()
  await heading.click()
  await expect(heading).toHaveText('## Just write')
  await page.locator('.md-h2').nth(1).click()
  await expect(heading).toHaveText('Just write')
})

test('the editor leaves the app’s own shortcuts alone', async ({ blog: { app, page } }) => {
  // A key the editor handles never reaches the menu, so the shortcut only works while the cursor is elsewhere.
  const shortcuts = await app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()!.items.flatMap((menu) => menu.submenu?.items ?? []).filter((item) => !item.role && item.accelerator).map((item) => String(item.accelerator)))
  expect(shortcuts).toContain('CmdOrCtrl+D')
  await page.locator('.md-h2').first().click()
  const taken = await editor(page).evaluate((el, all) => all.filter((shortcut) => {
    const key = shortcut.split('+').at(-1)!
    const mac = window.api.platform === 'darwin'
    return !el.dispatchEvent(new KeyboardEvent('keydown', {
      key: key.toLowerCase(), keyCode: /[A-Z]/.test(key) ? key.charCodeAt(0) : 0,
      metaKey: mac, ctrlKey: !mac, shiftKey: shortcut.includes('Shift'), bubbles: true, cancelable: true,
    }))
  }), shortcuts)
  expect(taken).toEqual([])
})

test('ticking a box changes the file', async ({ blog: { page, file } }) => {
  await scrollTo(page, 'Lists and tasks')
  await page.locator('.md-checkbox').nth(1).click()
  await expect.poll(() => file('Welcome.md')).toContain('- [x] Things to finish')
})

test('every season draws, and the choice is remembered', async ({ blog }) => {
  const { page } = blog
  for (const season of ['winter', 'spring', 'summer', 'autumn']) {
    await command(blog, 'weather')
    await expect(page.locator('.weather')).toHaveAttribute('data-season', season)
    await page.waitForTimeout(season === 'spring' ? 3500 : 300)
    const painted = await page.locator('canvas.weather').evaluate((canvas: HTMLCanvasElement) =>
      canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data.some((v) => v > 0))
    expect(painted).toBe(true)
    await page.screenshot({ path: `test-results/${season}.png` })
  }
  await command(blog, 'weather')
  await expect(page.locator('.weather')).toHaveCount(0)
  await command(blog, 'scheme')
  await page.screenshot({ path: 'test-results/light.png' })
  expect(await page.evaluate(() => window.api.getSettings())).toMatchObject({ weather: 'off', scheme: 'light' })
})

test('styles change the page, survive scrolling and are remembered', async ({ blog }) => {
  const { page } = blog
  const look = () => page.locator('.title').evaluate((el) => getComputedStyle(el).fontFamily)
  const seen = [await look()]
  for (const id of ['medium', 'openai']) {
    await command(blog, 'style')
    await expect(page.locator('.app')).toHaveAttribute('data-style', id)
    seen.push(await look())
    // The whole title shows, tails of letters included, without needing to scroll.
    expect(await page.locator('.title').evaluate((el) => el.scrollHeight - el.clientHeight)).toBeLessThanOrEqual(0)
    for (const scheme of ['light', 'dark']) {
      await command(blog, 'scheme')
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
  expect(await page.evaluate(() => window.api.getSettings())).toMatchObject({ style: 'openai' })
  await command(blog, 'style')
  await expect(page.locator('.app')).toHaveAttribute('data-style', 'claude')
})

test('the app icon follows the style, and light and dark', async ({ blog }) => {
  const { app, page } = blog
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
  // Claude dark to light, then Medium and OpenAI, which share the black and white one, then dark.
  for (const [name, attribute, value] of [
    ['scheme', 'data-scheme', 'light'],
    ['style', 'data-style', 'medium'],
    ['style', 'data-style', 'openai'],
    ['scheme', 'data-scheme', 'dark'],
  ]) {
    await command(blog, name)
    await expect(page.locator('.app')).toHaveAttribute(attribute, value)
  }
  await expect.poll(() => app.evaluate(() => (globalThis as unknown as { icons: string[] }).icons.length)).toBe(4)
  const [colorLight, medium, openai, monoDark] = await app.evaluate(() => (globalThis as unknown as { icons: string[] }).icons)
  expect(medium).toBe(openai)
  expect(new Set([colorLight, medium, monoDark]).size).toBe(3)
  expect([colorLight, medium, monoDark]).not.toContain('empty')
})

for (const size of [{ width: 1280, height: 800 }, { width: 900, height: 700 }]) test(`the sidebar glides open and shut at ${size.width} wide`, async ({ blog: { app, page } }) => {
  await app.evaluate(({ BrowserWindow }, to) => BrowserWindow.getAllWindows()[0].setBounds(to), size)
  const inner = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getContentBounds().width)
  await expect.poll(() => page.evaluate(() => innerWidth)).toBe(inner)
  const button = page.getByRole('button', { name: 'Files', exact: true })
  const sidebar = page.locator('.sidebar')
  // A slow machine drops frames while the app is still starting, so wait for a steady second.
  await page.evaluate(async () => {
    for (let steady = 0, last = performance.now(); steady < 60; ) {
      const now = await new Promise(requestAnimationFrame)
      steady = now - last < 50 ? steady + 1 : 0
      last = now
    }
  })
  for (const open of [false, true]) {
    const frames = await page.evaluate(async () => {
      const article = document.querySelector('article')!
      const seen: { left: number; width: number }[] = []
      const look = (): void => {
        const { left, width } = article.getBoundingClientRect()
        seen.push({ left, width })
      }
      look()
      const app = document.querySelector<HTMLElement>('.app')!
      const before = app.dataset.sidebar
      document.querySelector<HTMLElement>('.sidebar-button')!.click()
      while (app.dataset.sidebar === before) await new Promise(requestAnimationFrame)
      const start = performance.now()
      while (performance.now() - start < 900) {
        await new Promise(requestAnimationFrame)
        look()
      }
      return seen
    })
    const lefts = frames.map((frame) => frame.left)
    const seen = JSON.stringify(frames)
    const [first, last] = [lefts[0], lefts.at(-1)!]
    expect(Math.abs(last - first)).toBeGreaterThan(20)
    // It passes through the middle instead of jumping, and never overshoots.
    const [low, high] = [Math.min(first, last), Math.max(first, last)]
    expect(lefts.some((left) => left > low + 5 && left < high - 5), seen).toBe(true)
    expect(lefts.every((left) => left >= low - 1 && left <= high + 1), seen).toBe(true)
    // In a small window the column narrows to make room. That happens once, before it moves.
    expect(new Set(frames.slice(1).map((frame) => Math.round(frame.width))).size, seen).toBe(1)
    await expect(button).toHaveAttribute('aria-expanded', String(open))
    await expect(sidebar).toBeVisible({ visible: open })
  }
})

test('the timer can be set, started, paused and reset', async ({ blog: { page } }) => {
  const timer = page.getByRole('button', { name: /^Timer/ })
  const minutes = page.getByRole('textbox', { name: 'Minutes' })
  await timer.click()
  await page.getByRole('button', { name: 'More time' }).click()
  await expect(timer).toContainText('20:00')
  await page.getByRole('button', { name: '45', exact: true }).click()
  await expect(minutes).toHaveValue('45')
  await minutes.fill('')
  await expect(timer).toContainText('45:00')
  await minutes.fill('999')
  await expect(timer).toContainText('180:00')
  await minutes.fill('7')
  await page.screenshot({ path: 'test-results/timer.png' })
  await minutes.press('Enter')
  await expect(minutes).toBeHidden()
  await expect(timer).toContainText('06:5')
  await timer.click()
  await expect(timer).toHaveAccessibleName(/paused/)
  await timer.click()
  await expect(page.getByRole('button', { name: 'Resume' })).toBeVisible()
  await page.getByRole('button', { name: 'Reset' }).click()
  await expect(timer).toContainText('07:00')
  await page.keyboard.press('Escape')
  await expect(minutes).toBeHidden()
  await page.reload()
  await expect(timer).toContainText('07:00')
})

test('settings from when the app was called Drift carry over', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'blog-e2e-'))
  const root = path.join(dir, 'My old folder')
  mkdirSync(path.join(dir, 'Drift'))
  mkdirSync(root)
  writeFileSync(path.join(root, 'Kept.md'), 'still here')
  writeFileSync(path.join(dir, 'Drift/settings.json'), JSON.stringify({ root, lastFile: 'Kept.md', style: 'medium', scheme: 'light' }))
  const launch = () => _electron.launch({
    ...(process.env.BLOG_APP ? { executablePath: path.resolve(process.env.BLOG_APP) } : { args: ['.'] }),
    env: { ...process.env, BLOG_USER_DATA: path.join(dir, 'blog.md') } as Record<string, string>,
  })
  let app = await launch()
  let page = await app.firstWindow()
  await expect(page.locator('.app')).toHaveAttribute('data-style', 'medium')
  await expect(editor(page)).toHaveText('still here')
  await page.evaluate(() => window.api.setSettings({ style: 'openai' }))
  await app.close()
  // The old settings are only read once.
  app = await launch()
  page = await app.firstWindow()
  await expect(page.locator('.app')).toHaveAttribute('data-style', 'openai')
  await app.close()
  rmSync(dir, { recursive: true, force: true })
})
