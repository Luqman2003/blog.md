<div align="center">
  <img src="docs/logo.svg" width="96" alt="blog.md logo">
  <h1>blog.md</h1>
  <p><strong>A quiet markdown writing app for macOS and Windows</strong></p>
  <p>
    <a href="https://github.com/Luqman2003/blog.md/releases/latest">Download</a> ·
    <a href="#what-it-does">What it does</a> ·
    <a href="#shortcuts">Shortcuts</a> ·
    <a href="#run-it-from-source">Run it from source</a>
  </p>
</div>

blog.md has a real file tree, a freewriting timer, and weather that follows the seasons.

![Writing in blog.md: the window fades while the timer runs, then the seasons and styles change](docs/demo.gif)

## Download

Get the latest version from the [releases page](https://github.com/Luqman2003/blog.md/releases/latest).

| Your computer | File |
| --- | --- |
| Mac with Apple silicon (M1 or newer) | `mac-arm64.dmg` |
| Mac with an Intel chip | `mac-x64.dmg` |
| Windows | `win-x64.exe` |

- **Mac:** drag blog.md into Applications. It is signed and notarized by Apple.
- **Windows:** it isn't signed with a Windows certificate, so SmartScreen may warn you the first time. Choose **More info**, then **Run anyway**.

blog.md used to be called Drift. It picks up your settings and keeps using the same folder; on a Mac, delete the old Drift app once you've switched.

## What it does

- **Freewriting.** Start the timer and everything but the page fades. Turn deleting off and the only way is forward.
- **Plain files.** Your library is an ordinary folder of markdown. Nest folders, drag things around, rename, and open the same files in any other app. If you rename or move one in Finder while it's open, blog.md follows it.
- **Markdown in place.** Headings, lists, tasks, quotes, tables, images and highlighted code render as you write. The symbols come back on the line you are editing.
- **Photos, videos and files.** Drop or paste anything into a post. It is copied to an `assets` folder next to it; photos, videos and sound show in the page, and everything else becomes a link that opens it. Move the post and its files stay attached.
- **HTML too.** It renders in place the way GitHub shows a README, and clicking it brings back the code. Scripts never run.
- **Safe saving.** Entries save as you type. If another app changes a file you are editing, blog.md asks before replacing either version.
- **Seasons.** Snow in winter, a meadow in spring that grows with your word count, fireflies in summer, leaves in autumn. All at 12 frames a second, on purpose.
- **Three styles.** Write in the look of the Claude, Medium or OpenAI blog, each in light and dark. While the app is open its icon changes to match.

| Winter | Spring | Summer | Autumn |
| --- | --- | --- | --- |
| ![](docs/winter.png) | ![](docs/spring.png) | ![](docs/summer.png) | ![](docs/autumn.png) |

| Medium style | OpenAI style |
| --- | --- |
| ![](docs/medium.png) | ![](docs/openai.png) |

## Shortcuts

Use Ctrl in place of ⌘ on Windows.

| Keys | |
| --- | --- |
| ⌘N / ⇧⌘N | New entry / new folder |
| ⌘T | Start or pause the timer (click it to set the time) |
| ⌘D | Turn deleting off or on |
| ⌘E | Next weather |
| ⌘J | Next style |
| ⌘L | Light or dark |
| ⌘\ | Show or hide the files |
| ⌘B / ⌘I / ⌘K | Bold / italic / link, for the selection or the word at the cursor |
| / | On an empty line, a menu of everything you can insert |
| ⌘-click | Follow a link, or open a file |
| Tab / ⇧Tab | Move a list item in or out |
| ⇧Return | New line in the same list item |
| ⌘F | Find |
| ⌘+ / ⌘- | Text size |
| ⌘O | Use a different folder |

In the tree, use the arrow keys, F2 to rename, and right-click for everything else.

## Run it from source

Needs Node 22.12 or newer.

```bash
npm install
npm run dev
```

`npm test` runs the unit tests and `npm run test:e2e` drives the real app against a temporary folder. `npm run dist:mac` and `npm run dist:win` make installers in `dist/`. `npm run demo` records the video and pictures on this page (it needs ffmpeg).

## Adding a style

A style is one CSS file: variables first, then any rules of its own. Copy one from [`styles/themes`](src/renderer/src/styles/themes), change its `data-style` name, import it in `main.tsx` and list it in [`shared/styles.ts`](src/shared/styles.ts).

## Credits

The styles are tributes to the [claude.dev blog](https://claude.dev/blog/getting-the-most-out-of-opus-5-6/), Medium and the OpenAI blog, and the idea of a timer with nowhere to hide comes from [Freewrite](https://github.com/farzaa/freewrite). blog.md isn't affiliated with any of them. It is set in Instrument Sans, JetBrains Mono, Source Serif 4, Inter and Figtree, all under the SIL Open Font License.

MIT licensed.
