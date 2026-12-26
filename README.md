# Folio: a full-screen PDF reader with tabs

Folio is a PDF reader built to give the page as much of the screen as possible. It opens several PDFs at once in tabs, and every tab keeps its own page, zoom and theme. It also has focus and presentation modes, reading themes, search, highlights with notes, and it reopens every PDF at the page where you stopped.

It runs as a normal **Windows desktop app**. The same code also runs in any modern browser. Your PDFs never leave your computer.

![Folio with a PDF open, the page thumbnails on the left](docs/screenshots/thumbnails.png)

## Download

Get the latest version from the [Releases page](https://github.com/Vaibhav1962/folio-pdf-reader/releases):

| File | What it is |
| --- | --- |
| `Folio-Setup-1.0.0.exe` | Windows installer (64-bit). Adds Folio to the Start menu and the desktop, and adds Folio to the **Open with** list for PDFs. Installs for the current user only, so no admin rights are needed. |
| `Folio-portable-1.0.0.zip` | Portable version. Unzip it anywhere and run `Folio.exe`. It installs nothing and adds no shortcuts. |

### Installing on Windows

1. Download `Folio-Setup-1.0.0.exe` and run it.
2. **Windows SmartScreen will probably warn you** ("Windows protected your PC"). This happens because Folio is not code-signed, which costs money every year. Click **More info**, then **Run anyway**. If you'd rather not run an unsigned app, you can build it yourself from this source code (see below).
3. Follow the setup. Folio opens when it finishes.

To uninstall, go to **Settings > Apps > Installed apps**, find **Folio** and choose **Uninstall**. The highlights, notes and recent files that Folio stores stay in `%APPDATA%\Folio` until you delete that folder.

### Making Folio open your PDFs

Windows doesn't let an app make itself the default, so it takes one quick step from you:

1. Right-click any PDF and choose **Open with**, then **Choose another app**.
2. Pick **Folio** and tick **Always use this app to open .pdf files**.

After that, double-clicking a PDF opens it in Folio. If Folio is already open, the PDF opens in a new tab in the same window. You can also choose Folio for PDFs in **Settings > Apps > Default apps > Folio**.

## Features

- **Tabs.** Open as many PDFs as you like. Each tab remembers its own page, zoom, layout and theme. Folio reopens your tabs the next time you start it.
- **Focus mode (F).** Goes full screen and hides every toolbar until you move the mouse.
- **Hide the top bars (B).** Hides the tab bar and toolbar without going full screen, so the PDF fills the whole window. Point at the top edge, or press B again, to bring them back. Folio remembers this choice.
- **Fit and zoom.** Fit to width, fit to page, automatic, or any zoom from 50% to 400%, including Ctrl + mouse wheel. The zoom is remembered for each file.
- **Layouts.** Continuous scroll, single page, or a two-page spread like a book, with an option to show the cover page on its own.
- **Reading themes.** Light, dark, sepia, and a night mode that inverts the page colours for reading late.
- **Side panel (S).** Page thumbnails, the PDF's own outline (chapters and bookmarks), and your notes.
- **Search (Ctrl+F).** Finds text across the whole document, with every match highlighted and a count of matches. Move between matches with Enter and Shift+Enter.
- **Highlights and notes.** Select text, then pick one of four colours or add a note. You can also turn on the highlighter pen (H) to highlight anything you select. Click a highlight to change it or delete it. **Copy all** copies every highlight and note as a Markdown list.
- **Resume where you left off.** Each PDF reopens at the last page you read.
- **Recent files and drag-and-drop.** Drop PDFs anywhere in the window to open them. The start page lists your recent files with their thumbnails and how far you've read.
- **Presentation mode (P).** One page at a time, centred on black, full screen, with a red laser-pointer dot that follows the mouse. Click or press → for the next page, and right-click or press ← for the previous one.
- **Reading progress.** A thin progress bar, plus the number of pages left and an estimate of the time left, based on how fast you've been reading.
- **Password-protected PDFs** ask for their password.
- **Works offline.** Folio needs no internet connection. The fonts and the PDF engine are included.

| | |
| --- | --- |
| ![Highlights and notes](docs/screenshots/highlights-and-notes.png) | ![Two-page spread](docs/screenshots/two-page-spread.png) |
| ![Night theme](docs/screenshots/night-theme.png) | ![Start page with recent files](docs/screenshots/start-page.png) |
| ![Focus mode](docs/screenshots/focus-mode.png) | ![Presentation mode](docs/screenshots/presentation.png) |

## Keyboard shortcuts

Press **?** in Folio to see this list.

| Action | Keys |
| --- | --- |
| Next or previous page | → / ← |
| Scroll down or up | ↓ / ↑ |
| Next or previous screen | Space / Shift+Space, Page Down / Page Up |
| First or last page | Home / End |
| Go to a page | G |
| Focus mode, full screen | F (F11 in the app) |
| Hide or show the top bars | B |
| Presentation mode | P |
| Side panel | S |
| Change layout | L |
| Change reading theme | T |
| Zoom in or out | + / − (or Ctrl + mouse wheel) |
| Fit width / fit page | 0 / 9 |
| Open a PDF | O or Ctrl+O |
| Next or previous tab | ] / [ , or Ctrl+Tab / Ctrl+Shift+Tab in the app |
| Jump to tab 1 to 9 | Alt+1 … Alt+9 |
| Close tab | Ctrl+W in the app, or middle-click the tab |
| Search | Ctrl+F or / |
| Next or previous match | Enter / Shift+Enter |
| Highlight selected text, or turn the highlighter on or off | H |
| Highlight with a note | N |
| Close menus, leave modes | Esc |

## Privacy

Folio has no server, no account and no analytics. PDFs are read straight from your disk. To show your recent files and reopen your tabs, Folio keeps copies of the last 20 PDFs you opened in its own local storage, along with your reading positions, highlights and notes. In the desktop app this storage is in `%APPDATA%\Folio`. In a browser it's that browser's site storage. You can clear the list from the start page.

## Running it in a browser

The `app/` folder is a plain web page with no build step. Serve it from any static web server and open it in a modern browser. Opening `index.html` straight from disk with `file://` won't work, because browsers block the PDF engine's worker on `file://` pages. For example:

```
npx serve app
```

## Building from source

You need [Node.js](https://nodejs.org) 18 or newer.

```
git clone https://github.com/Vaibhav1962/folio-pdf-reader.git
cd folio-pdf-reader
npm install
npm start               # run Folio in a desktop window
npm run pack:win        # build dist/Folio-win32-x64 (works on Windows, macOS and Linux)
npm run dist:win        # also build the installer dist/Folio-Setup-1.0.0.exe
```

`dist:win` needs [NSIS](https://nsis.sourceforge.io) (`makensis`) on your PATH. On Windows, install NSIS. On Ubuntu, run `sudo apt install nsis`. To make the portable zip, zip the `dist/Folio-win32-x64` folder.

### How it's put together

```
app/                 the reader itself: HTML, CSS and JavaScript, no framework
  app.js             tabs, viewer, side panel, search, highlights, storage, shortcuts
  style.css          layout and themes
  vendor/            PDF.js 3.11.174 (Mozilla, Apache-2.0)
  fonts/             Inter and Space Grotesk (SIL Open Font License)
main.js              Electron main process: window, single instance, files from double-click
preload.js           the small bridge that passes opened files to the page
build/               app icon and PDF file icon
installer/folio.nsi  NSIS script for the Windows installer and "Open with" registration
scripts/pack.js      packages the app for Windows with @electron/packager
```

- Rendering, the text layer and search come from [PDF.js](https://mozilla.github.io/pdf.js/). Pages are drawn only when they scroll into view, so large PDFs stay fast.
- The desktop app serves `app/` over its own `folio://` scheme, so the PDF engine's worker runs the same way it does on the web.
- Highlights are saved as positions relative to the page, so they stay in place at any zoom level.

## Licence

Folio is released under the [MIT License](LICENSE). PDF.js is licensed under Apache-2.0 (see `app/vendor/LICENSE-pdfjs.txt`). The Inter and Space Grotesk fonts are licensed under the SIL Open Font License (see `app/fonts/`).
