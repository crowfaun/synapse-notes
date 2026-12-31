# Synapse

**A tile-canvas notes app with wikilinks, backlinks, graph view and spaced-repetition flashcards — built for medical school study.**

Synapse blends the linked-note model of Obsidian, the block-based writing of Notion, and the freeform canvas of XTiles. Pages live in folders, and each page is an infinite grid where you place notes, callouts, images, flowcharts, flashcards, MCQs and PDF readers as movable tiles. Everything is stored as plain Markdown in a local vault you own.

![Synapse — Heart Failure page with tiles, wikilinks and an anchored PDF excerpt](docs/screenshots/hero.png)

---

## Highlights

- **Tile canvas** — every page is a grid of draggable, resizable tiles: note, callout, flashcard, checklist, link, image, labelled image (occlusion), MCQ, flowchart and PDF reader.
- **Wikilinks & backlinks** — `[[Page]]`, `[[Page#Heading]]`, `[[Page^tile]]` and `![[embeds]]`, with automatic backlinks, an outline and a graph view.
- **Study tools** — cloze deletions (`{{c1::…}}`), flashcards and MCQs with SM-2 spaced repetition, quiz/review overlays, and a study dashboard with streaks, accuracy, mastery, activity, forecast, maturity and per-topic breakdowns driven by tags and tag groups.
- **PDF reader** — open a PDF as its own page, as a tile on any page, or in a split window docked to the left or right sidebar. Snip text or pictures into anchored excerpts that link back to the exact page and region, and assign citations to PDFs.
- **Citations & Zotero** — built-in citation manager with Vancouver/ICMJE, AMA 11th, APA 7th, Harvard, MLA 9th and Chicago 17th styles; `[@key]` citations, `:::bibliography` blocks, DOI/Crossref lookup, BibTeX/RIS/CSL-JSON import/export, and Zotero sync (local and Web API).
- **Glossary** — automatic term detection with styled hover cards, AI-generated definitions and a dedicated glossary panel.
- **AI assistant** — chat sidebar with note context and web search (Europe PMC, Wikipedia), plus AI flashcard/MCQ generation, glossary definitions and Mermaid flowcharts. Works with Ollama, OpenAI, OpenRouter, Gemini, Anthropic or a custom endpoint.
- **Anki import** — bring in `.apkg` and `.txt` decks.
- **Plugins** — built-in Mermaid AI and Google Calendar integrations, plus community JavaScript plugins. See [PLUGINS.md](./PLUGINS.md).
- **Local vault** — Markdown files in a folder you choose (File System Access API in the browser, or a native folder in the desktop app), with attachments and a `.synapse/workspace.json` metadata file.
- **Themes & appearance** — default and retro themes, callout styling, tag colours, canvas and editor preferences.

---

## Screenshots

### Link graph

Every page is a node and every wikilink an edge; tags become hubs and unresolved links appear as ghost nodes you can click to create.

![Link graph](docs/screenshots/graph.png)

### Study dashboard

Streaks, accuracy, mastery, daily review activity, card maturity, a seven-day forecast and progress broken down by tag group.

![Study dashboard](docs/screenshots/study.png)

### PDF reader in split view

Open a PDF beside your notes, docked to the left or right sidebar, and snip text or pictures into anchored excerpts with a jump-back link.

![PDF reader in split view](docs/screenshots/pdf-split.png)

### PDF library

PDFs stored in the vault, each assignable to a citation and openable as its own page, a tile, or a split pane.

![PDF library](docs/screenshots/pdf-library.png)

---

## Getting started

Requires Node.js 20+.

```bash
npm install        # install dependencies
npm run dev        # start the web app at http://localhost:5173
npm run desktop    # build and launch the Electron desktop app
npm run build      # production web build
npm test           # run the vitest suite
npm run typecheck  # TypeScript check
```

### Desktop app

Windows users can download the latest installer (`Synapse-Setup-<version>.exe`) from [GitHub Releases](https://github.com/crowfaun/synapse-notes/releases). The desktop build supports auto-updates via the release `latest.json` feed.

### Scripts

| Script | Purpose |
| --- | --- |
| `dev` | Vite dev server |
| `build` | Production web build |
| `preview` | Preview the production build |
| `typecheck` | TypeScript type check |
| `test` | Run unit tests (vitest) |
| `desktop` | Build and run the Electron app |
| `desktop:dev` | Run Electron against the dev server |
| `update:serve` | Serve a local update feed |
| `release:manifest` | Generate the update manifest |
| `dist` | Build the Windows installer |

---

## Vault format

A vault is a normal folder on disk:

```
MyVault/
├── attachments/          # images, PDFs and other embedded files
├── <folders>/<pages>.md  # one Markdown file per page
└── .synapse/
    └── workspace.json    # folders, tile layout, tags, settings, PDFs, references
```

Because notes are plain Markdown, your vault stays readable and portable outside Synapse.

---

## Tech stack

- **React 19**, **Zustand**, **Vite 8**, **TypeScript**
- **Electron 45** desktop shell with auto-update
- **pdfjs-dist** for the in-app PDF reader
- **Mermaid** for flowcharts and diagrams
- **Vitest** for unit tests

---

## Project structure

```
electron/          Electron main + preload (vault IPC, updates)
public/pdfjs/      pdf.js worker, cmaps, fonts and wasm assets
scripts/           Release manifest and update-feed helpers
src/
  components/      UI: canvas, tiles, sidebar, panels, PDF reader, glossary, references
  lib/             Markdown, wikilinks, SRS, citations, PDF helpers, vault backends
  store/           Zustand state and actions
  styles/          Application CSS and themes
docs/screenshots/  Screenshots used in this README
.github/workflows/ Release pipeline (tag v* → installer + latest.json + GitHub Release)
PLUGINS.md         Plugin authoring guide
```

---

## Releasing

Pushing a tag `vX.Y.Z` (matching `package.json`) triggers the release workflow, which builds the Windows installer, generates `latest.json` and publishes a GitHub Release.

---

## License

ISC
