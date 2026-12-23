# Drift

A quiet markdown writing app for macOS and Windows, with a real file tree, a freewriting timer, and weather that follows the seasons.

![Drift in winter](docs/winter.png)

## What it does

- **Freewriting.** Start the timer and everything but the page fades. Turn deleting off and the only way is forward.
- **Plain files.** Your library is an ordinary folder of markdown. Nest folders, drag things around, rename, and open the same files in any other app.
- **Markdown in place.** Headings, lists, tasks, quotes, tables, images and highlighted code render as you write. The symbols come back on the line you are editing.
- **Safe saving.** Entries save as you type. If another app changes a file you are editing, Drift asks before replacing either version.
- **Seasons.** Snow in winter, a meadow in spring that grows with your word count, fireflies in summer, leaves in autumn. All at 12 frames a second, on purpose.
- **Three styles.** Write in the look of the Claude, Medium or OpenAI blog, each in light and dark. The app icon changes to match while Drift is open.
- **Talk it over.** Copies your entry with a prompt and opens Claude or ChatGPT to paste it into.

| Spring | Summer | Autumn |
| --- | --- | --- |
| ![](docs/spring.png) | ![](docs/summer.png) | ![](docs/autumn.png) |

| Medium style | OpenAI style |
| --- | --- |
| ![](docs/medium.png) | ![](docs/openai.png) |

## Shortcuts

Use Ctrl in place of ⌘ on Windows.

| Keys | |
| --- | --- |
| ⌘N / ⇧⌘N | New entry / new folder |
| ⌘T | Start or pause the timer (scroll over it to change it, double-click to reset) |
| ⌘D | Turn deleting off or on |
| ⌘E | Next weather |
| ⌘J | Next style |
| ⌘L | Light or dark |
| ⌘\ | Show or hide the files |
| ⌘F | Find |
| ⌘+ / ⌘- | Text size |
| ⌘O | Use a different folder |

In the tree, use the arrow keys, F2 to rename, and right-click for everything else.

## Run it

Needs Node 22.12 or newer.

```bash
npm install
npm run dev
```

`npm test` runs the unit tests and `npm run test:e2e` drives the real app against a temporary folder. `npm run dist:mac` and `npm run dist:win` make installers in `dist/`.

The builds aren't signed with a paid certificate, so macOS and Windows will warn the first time someone opens a downloaded copy.

## Adding a style

A style is one CSS file: variables first, then any rules of its own. Copy one from [`styles/themes`](src/renderer/src/styles/themes), change its `data-style` name, import it in `main.tsx` and list it in [`shared/styles.ts`](src/shared/styles.ts). Then draw its pen nib in [`shared/marks.ts`](src/shared/marks.ts), run `npm run icon` and add the picture to `ICONS` in `main/index.ts`.

## Credits

The styles are tributes to the [claude.dev blog](https://claude.dev/blog/getting-the-most-out-of-opus-5-6/), Medium and the OpenAI blog, and the idea of a timer with nowhere to hide comes from [Freewrite](https://github.com/farzaa/freewrite). Drift isn't affiliated with any of them. It is set in Instrument Sans, JetBrains Mono, Source Serif 4, Inter and Figtree, all under the SIL Open Font License.

MIT licensed.
