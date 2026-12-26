# EPUB Exporter

Export notes as EPUB3 — a single note, or a whole book assembled from embedded chapters.

[![License: AGPL-3.0](https://img.shields.io/badge/License-AGPL--3.0-blue.svg)](https://github.com/johannes-kaindl/epub-exporter/blob/main/LICENSE) [![Docs: CC BY-SA 4.0](https://img.shields.io/badge/docs-CC%20BY--SA%204.0-lightgrey.svg)](https://github.com/johannes-kaindl/epub-exporter/blob/main/LICENSE-DOCS) [![Release](https://img.shields.io/github/v/release/johannes-kaindl/epub-exporter?label=release)](https://github.com/johannes-kaindl/epub-exporter/releases) [![Platform: Desktop + Mobile](https://img.shields.io/badge/Platform-Desktop%20%2B%20Mobile-blue.svg)](https://github.com/johannes-kaindl/epub-exporter/blob/main/manifest.json)

> 🇬🇧 English · [🇩🇪 Deutsch](https://github.com/johannes-kaindl/epub-exporter/blob/main/README.de.md)

<p align="center"><img src="https://raw.githubusercontent.com/johannes-kaindl/epub-exporter/main/docs/images/hero-clip.webp" width="800" alt="A book note beside the EPUB Exporter panel; Alt+arrow-down moves a chapter down, the embed lines in the note follow, a click on Export as EPUB writes the book, and its table of contents shows the new order"></p>

## Features

- **A book is a note.** Frontmatter carries the metadata, the embedded chapters form the spine — no separate project file that drifts out of sync.
- Export a single note, a book note, or an entire **folder** as EPUB3.
- **Folder as book.** Right-click a folder, choose *Create EPUB*, and its subfolders become chapters with a nested table of contents; a number in front of a name sets the order, a `0` hides, and a working copy lets you rename and reorder without touching the original.
- **Sidebar** with the chapter list; reordering by drag or `Alt+↑/↓` (desktop only) writes the new order straight back into the book note's embed spine.
- **Import a folder as a book** and **consolidate a book note into a folder** (numbered chapter files + `_assets/`).
- Metadata fields in German or English (`autor`/`author`, `titelbild`/`cover`, …).
- **Themes for the book.** The built-in book look, an Obsidian theme or your own CSS file; colors and fonts go into the book as plain values, light and dark.
- Images, internal links and code blocks travel into the book; anything EPUB cannot represent is simplified rather than swallowed, and reported afterwards.
- **Generate a cover** from the book note when the [Local Image Generator](https://github.com/johannes-kaindl/local-image-generator) plugin is installed.
- Builds the EPUB **without an external library** — which is why it also runs on mobile.

## Requirements

- **Obsidian 1.16.2** or newer.
- Desktop **and** mobile — the plugin is not desktop-only.
- For the chapter spine: a note whose embeds (`![[…]]`) name the chapters in the intended order. Everything else is optional.

## Install

**Community plugin list (recommended):** *Settings* → *Community plugins* → *Browse* → search for **"EPUB Exporter"** → install and enable.

**Manual install:** copy `main.js`, `manifest.json` and `styles.css` from a [release](https://github.com/johannes-kaindl/epub-exporter/releases) into `<vault>/.obsidian/plugins/epub-exporter/`.

**From source:** clone the repository, run `npm install && npm run build`, then copy the same three files into the same folder.

## Usage

### The book model

A book note is the single source of truth. Its frontmatter carries the metadata, its ordered embeds form the chapter spine:

```markdown
---
epub: true
title: Der Sandmann
author: E. T. A. Hoffmann
language: de
cover: assets/cover.png
---

![[01 Nathanael an Lothar]]
![[02 Clara an Nathanael]]
![[03 Nathanael an Lothar]]
```

The line `epub: true` (or `book: true`) marks the note as a book note; without it the note is exported as a single note and its embeds are not followed. Because the chapters are real embeds, the finished book is visible as such in reading view — there is no separate project file that could drift out of sync with the note.

Recognized fields are `title`, `author`, `language`, `identifier`/`isbn`, `description`, `publisher`, `date`, `series` + `series_index`, `subject`/`tags`, `rights` and `cover` — each **also under its German name** (`titel`, `autor`, `sprache`, `verlag`, `datum`, `reihe` + `reihe_nr`, `schlagworte`, `rechte`, `titelbild`). Without `title` the file name is used; without `identifier` a UUID is generated. The command **"Insert book frontmatter into note"** lays out the scaffold.

A note (or book note) chooses the look of its book with the property `book-theme`, else `theme`; a folder book uses the setting. The value is `book` (built in), the file name of a theme in the themes folder without `.css`, `obsidian` (the active theme) or `obsidian:<Theme name>`.

### Ways into an export

- **Sidebar** (command "Open sidebar" or the ribbon icon) — the book overview with the chapter list plus export and consolidate buttons.
- **Reorder chapters** — on desktop, in the sidebar by dragging or with `Alt+↑/↓`; the new order goes straight into the book note's embed spine, so the book reorders itself in reading view immediately.
- **Command** "Export as EPUB" — exports the active note.
- **A folder's context menu** — one entry, **Create EPUB**, opens the sidebar in folder mode (see [Folder as book](#folder-as-book)).
- **Book note → "Consolidate book to folder"** (command, sidebar or context menu) — moves the book into a folder of its own: book note + numbered chapter files + `_assets/`. A dialog picks whether chapters are copied or moved, and how many images come along.

<a href="https://raw.githubusercontent.com/johannes-kaindl/epub-exporter/main/docs/images/sidebar-book.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/epub-exporter/main/docs/images/thumbs/sidebar-book.png" width="380" alt="The EPUB Exporter panel for a book note: chapter list with drag handles, the hint “Drag to reorder · Alt+arrow keys”, and the buttons Export as EPUB, Edit metadata and Consolidate to folder"></a><br><sub>The panel — click the preview for full size</sub>

<a href="https://raw.githubusercontent.com/johannes-kaindl/epub-exporter/main/docs/images/reorder.gif"><img src="https://raw.githubusercontent.com/johannes-kaindl/epub-exporter/main/docs/images/reorder.gif" width="380" alt="A chapter is moved with Alt+arrow-down; the matching embed line moves with it in the book note"></a> <sub>Reordering, by dragging or with <code>Alt+↑/↓</code> — the embed line in the note moves with it.</sub>

<img src="https://raw.githubusercontent.com/johannes-kaindl/epub-exporter/main/docs/images/consolidate-modal.png" width="820" alt="The Consolidate to folder dialog: a summary line, the choice between copying and moving chapter files, and how many images come along">

Per chapter: `chapter_title` overrides the title in the table of contents, `epub_exclude: true` leaves a chapter out.

### Folder as book

Right-click a folder in the file explorer and choose **Create EPUB**. The sidebar switches to the folder mode: it shows the book as it will be exported (subfolders are chapters, their pages are sub-chapters, to any depth), a hint on the number rule, the working copy switch and the **Export as EPUB** button. The preview follows renaming, adding and deleting in the folder. The folder mode ends when you close it (the × in the panel header) or right-click another folder; switching the active note does not end it, and renaming or moving the folder in the file explorer is followed.

<a href="https://raw.githubusercontent.com/johannes-kaindl/epub-exporter/main/docs/images/sidebar-folder.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/epub-exporter/main/docs/images/thumbs/sidebar-folder.png" width="380" alt="The EPUB Exporter panel in folder mode: the folder “Field Notes” as a book with a page, a subfolder chapter with three pages, two more pages, a note that there is no working copy, and the buttons Export as EPUB and Create book note from folder"></a><br><sub>Click the preview for the full-size panel in folder mode</sub>

- **Order and names.** By default pages and subfolders sort by name, numbers compared as numbers (`2` before `10`). With *Use numbers at the start of a name for order* on, a number in front sorts the item (`01 - Intro`, `2. Next`; `1.10 Foo` comes after `1.2 Foo`) and is dropped from the title. A number that is `0` (`0 - Notes`, `000_Draft`) hides the item, a folder with everything in it; `01` does not hide. Digits that run straight into a letter belong to the name (`3D Grafik`). The panel says how many items are hidden.
- **Intro pages.** *Intro pages* lists page names, for example `README, {{folder_name}}` (`{{folder_name}}` is the name of the folder). A page with such a name opens its chapter and is the chapter's entry in the table of contents; the intro page of the chosen folder comes first in the book. A chapter without an intro page links to its first page.
- **Titles.** `chapter_title` in a note always wins. Otherwise *Page titles in a folder book* decides: the first heading (the file name if there is none), or the file name.
- **Links between pages** are resolved by the full path of the page, so `[next](README.md)` leads to the `README.md` next to it even when many pages carry that name. An anchor (`#section`) is dropped: the link leads to the start of the page. A link to a page outside the book (hidden, excluded, in another folder) becomes plain text.
- **Table of contents.** Nested in both `nav.xhtml` and `toc.ncx`, so a reader can jump to any chapter.
- **Working copy.** Set a *Working directory* (a vault folder) in the settings. The panel's *Working copy* switch then offers *Create working copy*: the whole folder tree, images and attachments included, is copied to `<working directory>/<vault path of the folder>`. Preview and export read the copy, and the EPUB is written next to the copy. An existing copy is never overwritten, because you renamed things there, and nothing is copied back to the original. The copy is built in a helper folder next to the target and renamed at the end, so an interrupted copy never leaves a half copy under the target name; a leftover helper folder goes to the trash on the next try.
- **Order in the front matter.** *Write order into notes* gives every page in the book `epub_order` (its place) and, where there is none yet, `epub_exclude: false`. Notes the book leaves out (hidden by the name rule, or excluded) are not written, and nothing else in a note changes. It writes into the working copy while that is on and exists; writing into the originals asks first. If one note cannot be changed, nothing is written. From then on `epub_order` goes before the name rule: items with a number come first, by that number, a chapter by the lowest one inside it.
- **Book base.** *Create book base* writes `EPUB order.base` into the folder (an existing file is left alone) and opens it: the notes of that folder as table, cards, list and *EPUB chapters*, with `epub_order`, `epub_exclude` and `epub_chapter`.
- **EPUB chapters.** One column per folder of the book. Drag a page to reorder it or into another chapter (`Alt` + arrow keys do the same). This writes `epub_order` into the pages and, on a change of column, `epub_chapter` into the moved one (the folder below the book's folder, `/` for the top level; moving a page back to its own folder removes it). No file is moved. The view writes only in a base made with *Create book base*, not in the vault root, and asks once per folder (until Obsidian restarts) before writing outside the working directory; everywhere else it only shows. Dragging needs a mouse: on a phone or tablet use the table.
- **Create book note from folder.** The panel also keeps the earlier import: it writes a book note with one embed per file of the folder (flat, in file name order). It used to be an entry in the folder's context menu.

## Command line

The plugin adds commands to Obsidian's command line interface (it has to be switched on in Obsidian's general settings; the interface exists since Obsidian 1.12.2, and this plugin needs 1.16.2 anyway). They run as `obsidian <command>`, work against the running desktop app and answer in English. Put `vault=<name>` **in front of** the command to pick a vault. Add `format=json` for scripts, and read `ok` in that answer to see whether the call succeeded.

| Command | Parameters | What it does |
|---|---|---|
| `epub-exporter:status` | | Lists the commands and the settings that decide what an export does |
| `epub-exporter:chapters` | `path=`, `file=` or `folder=`; none means the active note | Reads: the chapters an export would have, and embeds without a target |
| `epub-exporter:export` | exactly one of `path=`, `file=`, `folder=`; `dry-run` | Writes the EPUB to the **Output destination** of the settings |
| `epub-exporter:insert-frontmatter` | exactly one of `path=`, `file=`; `dry-run` | Adds the missing book fields to one note; existing fields stay as they are |
| `epub-exporter:consolidate` | exactly one of `path=`, `file=` (a book note); `dry-run` | Copies the book note and its chapters into a new folder beside it; the originals stay |
| `epub-exporter:consolidate-move` | like `consolidate`, plus `overwrite` | The same, but moves the notes; without `overwrite` it only shows what it would do |

`path=` is an exact path from the vault root, `file=` is resolved like a wikilink, `folder=` names a folder below the root (the whole vault is not one book). `dry-run` writes nothing and names the file the real call would write.

```text
$ obsidian epub-exporter:chapters path=shelf/Garden.md
shelf/Garden.md would export as "Garden Book" with 2 chapters.
1. Roses (shelf/Roses.md)
2. Tools (shelf/Tools.md)
missing: Missing Chapter
```

A dry run and the export itself (answers shortened to the fields that carry the result):

```text
$ obsidian epub-exporter:export path=shelf/Garden.md dry-run format=json
{"ok":true,"effect":"none","dry_run":true,"planned":{"effect":"created","paths":["shelf/Garden Book.epub"]}, …}

$ obsidian epub-exporter:export path=shelf/Garden.md format=json
{"ok":true,"effect":"created","paths":["shelf/Garden Book.epub"],"data":{"chapter_count":2,"missing":["Missing Chapter"], …}}
```

A second export to the same place answers `"effect":"changed"`: the file was replaced, without a question, as in the app. `insert-frontmatter` answers `changed` the first time and `unchanged` when nothing is missing:

```text
$ obsidian epub-exporter:insert-frontmatter path=Draft.md format=json
{"ok":true,"effect":"changed","paths":["Draft.md"],"data":{"note":"Draft.md"}, …}
```

An export is refused, and nothing is written, when it cannot be done from a command line:

```text
$ obsidian epub-exporter:export path=Loose.md format=json
{"ok":false,"error":{"code":"refused","message":"the output destination is \"Share / open in another app\", which opens a dialog of the system","hint":"Change \"Output destination\" in the settings of the plugin to a place in the vault."}, …}
```

It is also refused when there is no chapter and while the Obsidian window is hidden (the chapters would not be drawn). `insert-frontmatter` refuses a frontmatter block it cannot read.

- **Besides the files in `paths`**, an export creates the folders that are missing on the way to its destination (custom folder, attachment folder). A folder export reads the working copy when that switch is on and the copy exists; it never creates one.
- **Attachment folder:** the dry run creates nothing, not even the folder. In the rare case that the path cannot be told without Obsidian creating it, the dry run is refused and says so.
- **Large books:** the answer comes when the file is written, so a large book can take longer than a minute. The command line was measured to wait up to 300 seconds for an answer (with the Obsidian window visible); longer exports have not been measured.

## Configuration

*Settings* → *Community plugins* → **EPUB Exporter**:

| Setting | Default | Meaning |
|---|---|---|
| Output destination | Beside the note | Or: attachment folder, custom folder, or "Share / open in another app" (mobile). "Share" writes the file to a hidden `.epub-export` folder in the vault, replacing your earlier exports there; anything else in that folder is deleted only after you confirm |
| Custom folder | *(empty)* | Shown when the output destination is "Custom folder"; suggests vault folders as you type |
| Default book language | `en` | Used when a book note has no language field |
| Theme | Book (built in) | Look of the book: built in, a file from the themes folder, the active Obsidian theme or an installed one. A note can override it (`book-theme`, `theme`) |
| Themes folder | *(empty)* | Vault folder with your own theme files (`.css`, Obsidian's variables under `.theme-light` / `.theme-dark`). When the Settings Assistant shares a themes folder, that one applies |
| Custom CSS | *(empty)* | Added to the end of the book's style sheet; left out as a whole (with a notice) if it would load anything from outside |
| Open sidebar on startup | off | Reveals the EPUB Exporter panel when Obsidian starts |
| Consolidate: chapter files | Copy | Copy (keep originals) or move |
| Consolidate: images | Full | Cover + all chapter images, cover only, or none |
| Use numbers at the start of a name for order | off | Folder as book: a number in front of a name sets the order and is dropped from the title; a number that is 0 hides the item |
| Working directory | *(empty)* | Folder as book: vault folder that holds the working copies; empty means no working copy |
| Intro pages | *(empty)* | Folder as book: names of the page that opens a chapter, separated by commas, with `{{folder_name}}` for the folder's name |
| Page titles in a folder book | First heading | Or the file name; `chapter_title` in a note always wins |

How much of a theme reaches the book: only the active Obsidian theme is read completely, in its current light or dark mode. Other themes and theme files give only the values written literally in them; background and text color apply only as a pair, and everything missing keeps the built-in look.

The two consolidate settings are only the **default** in the dialog — it lets you deviate per run.

<a href="https://raw.githubusercontent.com/johannes-kaindl/epub-exporter/main/docs/images/settings.png"><img src="https://raw.githubusercontent.com/johannes-kaindl/epub-exporter/main/docs/images/thumbs/settings.png" width="380" alt="The EPUB Exporter settings tab with all its settings"></a><br><sub>Click the preview for the full-size settings tab</sub>

## How it works

The EPUB is built entirely inside the plugin, without an EPUB or ZIP library: a minimal, uncompressed ZIP writer puts `mimetype` first (as the specification demands), followed by the container, the OPF package and the navigation document. That is why the export also works on mobile and needs no network connection.

Each chapter is rendered by Obsidian and then translated from the DOM into XHTML. Whatever EPUB does not know is degraded to the closest element rather than dropped — a notice reports how many elements that affected. Code blocks are swapped for placeholders before rendering and put back unchanged afterwards, so no syntax highlighting ends up in the book; a Mermaid block goes in as a picture of the diagram (one that cannot be drawn, or that could load something from the web, stays as code). Images from the vault are stored once each with the media type read from their content (PNG, JPEG, GIF, SVG, WebP), and a chart drawn on a canvas becomes a picture; a picture from the web is not embedded, the book has a link in its place; web links stay links, links to notes within the same book become internal jump targets, links to other notes become plain text.

On a computer the export does not request the web pictures in your notes. On an iPhone, Obsidian still requests a picture written as `![](https://…)` while it draws the note for the export; it is not in the book. iPad is not measured. One limit applies everywhere: a YouTube or X address and some raw HTML (for example the `poster` of a video, a web address in a `style`, or an `<iframe>`) inside an *embedded* note still load once while the note is drawn.

What is not in the book:

- **An embedded PDF** is missing, and no notice says so. Pass the file on separately.
- **A video in an embedded note** is missing without a link in its place; the notice after the export counts it as simplified.
- **A Mermaid diagram with a backslash in it**, for example a formula such as `$$\frac{a}{b}$$`, stays as code. Formulas without a command, such as `$$x^2$$`, and line breaks written as `\n` are fine.
- **On Android** the export is not measured. Pictures from the vault can be missing there.

## Documentation

- [Documentation index](https://github.com/johannes-kaindl/epub-exporter/blob/main/docs/README.md)
- [Getting started](https://github.com/johannes-kaindl/epub-exporter/blob/main/docs/getting-started.md) — from the install to your first EPUB
- [Troubleshooting](https://github.com/johannes-kaindl/epub-exporter/blob/main/docs/troubleshooting.md) — the messages you may see, what they mean and what to do

## License

AGPL-3.0-or-later — see [LICENSE](https://github.com/johannes-kaindl/epub-exporter/blob/main/LICENSE). The documentation is licensed CC BY-SA 4.0, see [LICENSE-DOCS](https://github.com/johannes-kaindl/epub-exporter/blob/main/LICENSE-DOCS).
