# Changelog

All notable changes to this project are documented here. Format based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), versioning according to [Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.16.3] — 2027-01-01

### Fixed

- A control character in a note, such as NUL or the colour codes of pasted terminal output, is left out of the book. Until now it made the chapter invalid XML.
- A code block inside an HTML element such as `<center>`, `<font>` or `<Tabs>` is in the book as code. Until now the book showed a placeholder word there. Other blocks inside such an element keep their structure too.
- Where a PDF, canvas, office, audio or video file is embedded, the book names the file, and the notice after the export counts it as simplified. Until now it was missing without a word.
- A change to a property is no longer reported as done when you enter that property in *File properties* before it shows the new value; in that case the old value came back.

## [0.16.2] — 2026-12-31

### Security

- While Obsidian draws the note for an export, every web address in its text, also in embedded notes over several levels, points to a host that cannot exist, so nothing is requested. Until now an iPhone still requested a picture written as `![](https://…)`. The check on formulas stays in place for another 30 seconds. On iPhone and iPad, what another plugin or an embedded canvas loads by itself is not covered. Measured on a computer; iPhone and iPad have not been measured again.

### Changed

- Diagrams and search blocks shown as source text count among the simplified elements in the notice.

### Fixed

- Where a note mentions `<style>` in inline code, inline code and indented code below that paragraph come out as written.
- Rare losses of settings are closed: on a new device that receives a damaged `data.json`, a change you make no longer overwrites it.

## [0.16.1] — 2026-12-26

### Changed

- A picture from the web, which was silently left out of the book, is now a link with the name of the picture (inside a link only its name).
- On a computer, an export does not request the web addresses in your notes. On an iPhone, Obsidian still requests a picture written as `![](https://…)` during the export, although it is not in the book. iPad is not measured. A YouTube or X address and some raw HTML inside an embedded note still load once, see SECURITY.md.
- A Mermaid diagram that could load something from the web stays as code, in doubt as well.
- A theme file of yours that refers to something outside (`@import`, a `url()` to another place) or cannot be checked is named in a notice after the export, with the line. Until now it was missing from the book without a word. A theme installed in Obsidian does not count.

### Fixed

- **Missing text:** if a note has three backticks inside a comment (`%%` or `<!-- -->`) or a formula, everything from there to the next code block was missing from the book, often the rest of the chapter, and nothing said so. If you made a book from such notes with an earlier version, export it again.
- Code below a list item, and code indented by four spaces that contains three backticks, could come out as a word like `EPUBEXPORTERCODE0` instead of the code.
- If Obsidian saves the book note at the moment the plugin writes into it, for example because you switch to another note, nothing is lost any more: book properties, chapter order, order numbers, the cover link and “Consolidate”. Until now such a change could be missing from the note although it had been reported as done.
- If a cover was created but the link did not reach the book note, the message gives the path of the image and the reason, and the next try adds only the link instead of drawing another image. A cover field written over several lines no longer ends in “Cover saved”.
- If you rename the book note while the cover is being drawn, it still gets the link. A failure after you closed the dialog appears as a notice.
- A chapter you add to the book note while “Consolidate” is running stays in the book, and no chapter appears twice.
- “Write order” changes nothing if one of the notes is not stored as UTF-8. Before, the other notes got their number and the book was rearranged. If a note cannot be written, the message names it.
- If `data.json` is there but cannot be read (damaged or half synced), the plugin does not start. Until now it started with default settings. The file stays as it is. A notice names it and offers “Start over with default settings”, which keeps the damaged file under another name. As soon as a readable version arrives, for example from Obsidian Sync, the plugin starts by itself.
- Command line: a control character in an answer (from a note title, for example) can no longer clear the terminal or cover earlier lines.
- README: web links stay links in the book. The earlier text said that links pointing outside become plain text.

### Known limits

- New in this version: where a note mentions `<style>` in inline code without a later `</style>`, inline code and indented code in the paragraphs below can look wrong in the book: `&lt;style>` instead of `<style>`, and a long string instead of the address in an example such as `<img src="https://…">`. Code blocks between backticks are not affected. The next version is planned to correct this.
- A Mermaid diagram with a backslash in it, for example a formula such as `$$\frac{a}{b}$$`, stays as code. Formulas without a command, such as `$$x^2$$`, and line breaks written as `\n` are fine.
- An embedded PDF is missing from the book, and no notice says so. Pass the file on separately.
- A video in an embedded note is missing from the book, without a link in its place. The notice after the export counts it as simplified.
- On Android the export is not measured. Pictures from the vault can be missing from the book there, above all those with a `file:///` address. According to the code, 0.16.0 behaves the same.

## [0.16.0] — 2026-12-24

### Added

- Folder books: write the order into notes, and create a book base with an EPUB chapters view to reorder pages and move them between chapters.

### Fixed

- Mermaid diagrams exported from a dark theme no longer have invisible arrows.

## [0.15.4] — 2026-12-23

### Fixed

- README: web images are not embedded in the export, but Obsidian may still load them while drawing the note. The earlier text said they are not loaded.

## [0.15.3] — 2026-12-23

### Changed

- Requires Obsidian 1.16.2 or later.

### Fixed

- Docs now say that reordering chapters by drag or Alt+arrow keys works on desktop only.

## [0.15.2] — 2026-12-22

### Documentation

- Troubleshooting names the button "Create book note from folder"; README notes about mobile export and command names corrected.

### Changed

- The plugin is built with obsidian-kit 0.161.1 and code-kit 0.131.1.

## [0.15.1] — 2026-12-13

### Fixed

- Moving chapters with Consolidate keeps the links Obsidian updated in the book note (frontmatter and Markdown links).

## [0.15.0] — 2026-12-11

### Added

- Mermaid diagrams are exported as pictures. A diagram that cannot be drawn stays in the book as code.
- Command line: `consolidate` and `consolidate-move` gather the chapters of a book into one folder.
- The help row in the settings has a button to request a feature.

### Fixed

- Consolidating no longer points the book note at chapters that failed to copy or move, updates the links in its text when moving, keeps links unambiguous when chapter names repeat, never overwrites a chapter copy with the book note and reports missing attachments.
- The export progress counts chapter notes only.
- A failed share is no longer reported as success.
- A link written in a different Unicode form (for example by a Linux tool) now finds its note.

## [0.14.0] — 2026-12-10

### Added

- Exports with more than one chapter show their progress, with a **Cancel** button.

### Changed

- Folder books sort the same on every device (umlauts come after z).
- Frontmatter keys are found in any spelling.

### Fixed

- Consolidating a book keeps dead embeds, section links and text between chapters, and no longer overwrites a folder that differs only in case.
- An existing EPUB is replaced safely.
- The title of an embedded note gets its own paragraph.

## [0.13.0] — 2026-12-06

### Changed

- **Settings page:** the settings open as one overview with the sections Book, Chapters, Folder as a book, Storage and Appearance instead of one flat list. The output destination is now the row shared with the other exporters, and "Open the sidebar on startup" is the shared row too; your stored values are kept.
- **Your own CSS:** a CSS file that would load something (an `@import` or a `url()` that points outside the book) is no longer applied in part: it is left out of the book as a whole, and the export reports which file and which line caused it.

## [0.12.0] — 2026-12-05

### Added

- **Themes for the book.** Three new settings: *Theme* (the built-in book look, an installed Obsidian theme, the active Obsidian theme, or one of your own `.css` files), *Themes folder* (a vault folder with your theme files; a folder shared by the Settings Assistant goes first) and *Custom CSS*. A note chooses its own theme with the property `book-theme` or `theme`. The colors and fonts of the theme are written into the book as plain values, light and, where the theme has it, dark (`prefers-color-scheme`); the raw theme CSS never goes into the book. An unknown theme falls back to the built-in look and the export says so; a theme file or a theme that cannot be read never stops an export. Custom CSS that would load anything from outside (`@import`, a foreign `url()`, a name hidden by an escape) is left out of the book as a whole, and the export names the line. The command line reports the theme in the answer of `export` and in `status`.

### Known limits

- Only the **active** Obsidian theme is read completely, and only in its current light or dark mode. Every other theme and every file in the themes folder gives just the values written literally in it (no `var()`, no calculations on other variables), so several of its colors and fonts may be missing; colors apply only when background and text both come through. Not measured on iPhone, iPad, Windows or Linux.
- E-readers differ in what they honour: a reader may override colors or ignore the dark rules.

### Changed

- Internal restructuring, no intended change in behaviour: the code of the plugin now lives in obsidian-kit as the app `epub-exporter` and is vendored into this repository. Kit pins move to obsidian-kit 0.132.0 and code-kit 0.112.0.

## [0.11.0] — 2026-12-05

### Added

- **Commands at the Obsidian command line** (Obsidian 1.12.2 or newer, answers in English, `format=json` for scripts): `epub-exporter:status` (settings and the available commands), `epub-exporter:chapters` (the chapters an export of a note or folder would have; without a target, of the active note), `epub-exporter:export` (a note or folder to the output destination of the settings, with `dry-run`) and `epub-exporter:insert-frontmatter` (the missing book fields of a note, with `dry-run`). See the README, "Command line". An export is refused while the window is hidden, while the output destination is "Share / open in another app", or when there is no chapter. For the destination "attachment folder" the dry run creates nothing, also not the folder; it is refused when the path cannot be told without Obsidian creating it (the folder is missing and Obsidian would rewrite the file name, or its setting cannot be read).

### Changed

- A picture source that points into Obsidian (`app:`, `capacitor:`) is resolved to its vault file by the shared building block; one that belongs to no file is no longer replaced by a vault file of the same name.
- obsidian-kit 0.126.0 and code-kit 0.105.0. An error answer at the command line always follows the answer contract (a command that only changes plugin state says so, and no change is claimed without a path).

### Known limits

- Not measured at the real command line: an export that takes longer than 60 seconds, a hidden window, a relative attachment-folder setting, a folder export into the attachment folder, an already existing working copy, and render findings of other plugins.

## [0.10.0] — 2026-12-02

### Changed
- **Requires Obsidian 1.15.1 or newer** (before: 1.8.7). The settings tab is drawn from its declarative definitions only, and the "Custom folder" row appears when the output destination is "Custom folder" (before, it was always listed).
- Pictures inside the EPUB are stored as `media/<content hash>.<ext>` (before: `images/img-NN.<ext>`): a picture used twice is packed once, and the media type is read from the file's content, so a JPEG named `.png` is declared as a JPEG.
- A chart or other drawing on a canvas is exported as a picture.
- The notices about a chapter that could not be drawn completely use the wording of the kit renderer.
- Kit pins move to obsidian-kit 0.116.0 and code-kit 0.97.0. ZIP writer, picture registry, link resolution, folder watching of the sidebar, opening notes and the sidebar, and creating the book note on folder import now come from the kits.

### Fixed
- **Two pictures with the same file name in different folders no longer end up as the same picture.** The export looked a rendered picture up by its file name alone and could pack the other file twice; it now takes the file the page actually shows (measured in Obsidian 1.15.1).
- A remote picture (`https://…/logo.png`) is no longer replaced by a vault file of the same name; it is left out and counted as a simplified element.
- A note embedded in a heading (`## Title ![[Note]]`) gives valid XHTML: the heading is split around the embedded content (EPUBCheck rejected it with RSC-005).
- Consolidating a book to a folder finds pictures and covers written as percent-encoded Markdown links (`![](my%20picture.png)`).
- If the book note cannot be created on folder import, a notice says so.

## [0.9.8] — 2026-11-25

### Fixed
- **A note embedded in running text (`![[Note]]` or `![[Note#Heading]]` inside a paragraph) gives valid XHTML.** Obsidian draws the embed as an inline wrapper with the note's headings and paragraphs inside, and the chapter carried them as `<p><span><h1>…</h1><p>…</p></span></p>`; EPUBCheck rejected that (RSC-005) and strict readers could drop or misplace the text. A paragraph or inline element that holds blocks is now split around them: the text before and after the embed stays a paragraph of its own, the embedded headings, paragraphs and lists follow as blocks.

### Changed
- Kit pins move to obsidian-kit 0.111.0 and code-kit 0.91.1 (before: 0.109.1 and 0.89.0). Splitting a note's front matter uses `splitFrontmatter` of the kit (fence rules after Obsidian: an empty `---`/`---` block is a block, a line `---x` does not close it, a byte order mark before the fence means no block). Escaping in chapters, package and table of contents uses `escapeHtmlText`/`escapeHtmlAttr` of the kit (an apostrophe in a title or attribute is now written as `&#39;`, which every reader decodes); folders are created with `ensureDir` of the kit (missing parents included). No other change in behaviour.

## [0.9.7] — 2026-11-25

### Fixed
- The Obsidian Community Store scanner flagged "Avoid using globalThis, use window or activeWindow" (medium) in the vendored kit renderer, which kept the plugin at "Satisfactory" instead of "Passed". The renderer now names the member it uses instead of a `globalThis` type reference (obsidian-kit 0.109.1). No change in behaviour.

## [0.9.6] — 2026-11-24

### Fixed
- **An embedded section (`![[Note#Heading]]`) of a note you just created or changed is exported as that section, not as the whole note.** The export now waits up to five seconds until Obsidian has indexed the embedded note in its current version; if it has not by then, a notice names the note. Chapters are drawn by the kit renderer `withRenderedNote` (obsidian-kit 0.109.0): the render host is attached to the document instead of floating loose, a render that does not return within ten seconds or a block that is still loading is reported as a notice instead of passing silently, and an export while the Obsidian window is hidden stops with a notice instead of writing empty chapters.
- A cover prompt that is only a clock time (`14:55`, `1:30:00`) is written in quotes. Before, the bare text stood in the book note's properties, and Obsidian 1.15.0 reads it as the number 895 (sexagesimal form of YAML 1.1). Text such as `12:30pm` stays unquoted (kit `frontmatter` 0.108.0).

### Changed
- Kit pins move to obsidian-kit 0.109.0 and code-kit 0.89.0 (`render-note`, `clock`, `mermaid-wait`, `timeout`, `error-message` and `fences` vendored for the renderer; the styles carry `RENDER_NOTE_CSS`). Before that, obsidian-kit 0.108.0 and code-kit 0.88.0. The private reader for the author and subject lists is replaced by `coerceStringList` of the kit (same result: a single value is a list of one, numbers and dates become text, empty entries drop out).

## [0.9.5] — 2026-11-19

### Changed

- **The command that opens the panel drops the plugin name from its name (UI-STANDARD §11).** The palette shows "EPUB Exporter: Open export sidebar" instead of "EPUB Exporter: Open EPUB Exporter sidebar" (German: "Export-Seitenleiste öffnen"); the ribbon tooltip of the book icon reads the same. The command id stays, so bound hotkeys keep working.

### Fixed

- **A chapter with thousands of unclosed code fences or unclosed image links no longer stalls the export.** Looking for the end of a code fence and for the closing bracket of an image embed or link rescanned the rest of the text for every opener that had no end, so the time grew with the square of the length (50,000 characters of `![[` took about three seconds). Both now read the text once; results are unchanged.

## [0.9.4] — 2026-11-15

### Fixed

- Front matter is only written when Obsidian can read it; notes whose front matter Obsidian shows as “Invalid properties” stay untouched (before, the plugin wrote into them without the property becoming visible). A block list with a blank line or a comment line inside no longer leaves the rest of the list behind as the value of the key before it when the plugin sets a field of a book note (kit `frontmatter-patch` 0.94.0).
- A cover image whose path contains `[ ] # ^ |` is stored as plain text instead of a link to a different file (`wikilinkOf` of the kit).

### Changed

- Front matter reading follows Obsidian: a closing `---` fence followed by a space or tab no longer closes the block, as in Obsidian itself. Control characters are removed from file names. Shared building blocks updated to obsidian-kit 0.94.0 and code-kit 0.73.0.

## [0.9.3] — 2026-11-14

### Changed

- A callout keeps its place in the book: the box is set as a quotation (indented, with a bar), its title stands as a bold paragraph of its own instead of loose text before the content, and the callout type (note, warning, …) is kept as a class. The coloured box is still simplified, so the notice still counts it.

### Fixed

- Writing the cover or the cover prompt into a note whose key held a block list with a blank line or a comment inside it left the rest of the list behind and glued it to the key before it. The kit's frontmatter writer (0.89.0) now finds the end of such a value correctly.

## [0.9.2] — 2026-11-12

### Changed

- The notice after an export now says which kinds of elements were simplified (for example "image 3, callout 12"), not only how many.
- A task-list item keeps its state in the book: an open item starts with ☐, a done one with ☑ (before, the checkbox vanished and both looked alike). The decorative icon in a callout title is dropped silently and no longer counted as a simplified element.
- A link that points into Obsidian (`obsidian://…`) becomes plain text in the book instead of a dead link in the reader, and counts as a simplified element.

## [0.9.1] — 2026-11-11

### Changed

- **The status line of the cover dialog ("Ready", "Checking …", "Generating …", errors) is now the kit's status indicator** (`obsidian-kit` 0.76.0, `status-indicator` only; the kit pin of the other modules stays). Same four states with icon and colour as before; the whole line now carries its text as the accessible label, and the text is a little larger (the kit's small UI size instead of the smaller one). While the cover is being made the icon turns in the muted text colour instead of the accent colour, and it stands still under "reduce motion".

## [0.9.0] — 2026-10-28

### Added

- **Folder as book.** Right-click a folder and choose "Create EPUB": the sidebar shows the folder as a book (subfolders are chapters, their pages are sub-chapters, to any depth) and exports it with a nested table of contents in `nav.xhtml` and `toc.ncx`. Links between pages are resolved by the full path of the page, so `README.md` leads to the `README.md` next to it; an anchor (`#section`) is dropped and the link leads to the start of the page.
- **Order by name.** The new setting "Use numbers at the start of a name for order" (off by default) sorts by a number in front of a name (`01 - Intro`, `1.10` after `1.2`) and drops it from the title; a number that is 0 (`0 - Notes`, `000_Draft`) hides the item, `01` does not.
- **Intro pages and titles.** The setting "Intro pages" (for example `README, {{folder_name}}`) makes a page the entry of its chapter; "Page titles in a folder book" takes a page's title from its first heading (the default) or from its file name. `chapter_title` in a note always wins.
- **Working copy.** The setting "Working directory" and a switch in the sidebar let you work on a copy of the folder in the working directory instead of the original. The copy is built in a helper folder and renamed at the end, so an interrupted copy leaves nothing under the target name; an existing copy is never overwritten and never copied back. The EPUB is written next to the copy.

### Changed

- **The folder's context menu has one entry, "Create EPUB",** instead of "Export folder as book" and "Import folder as book note". The import is now the button "Create book note from folder" in the sidebar; it works as before.
- **A folder export now reads the whole folder tree.** It used to take only the files directly in the folder, in file name order, with the file name as the chapter title and a flat table of contents.
- **While the folder mode is open, renaming or moving the chosen folder (or one above it) keeps the sidebar on it** instead of falling back to the active note.

## [0.8.1] — 2026-10-26

### Changed

- **"Insert book frontmatter into note" now says so when there was nothing to add.** On a note that already has every book field, the message reads "Book frontmatter is already complete." instead of "Book frontmatter added."; the note is not touched either way. The same message appears when you press "Edit metadata" or "Make book" in the sidebar.

## [0.8.0] — 2026-10-25

### Changed

- **"Insert book frontmatter into note" no longer rewrites the whole front matter block.** It adds the missing book fields behind your own lines and leaves those as they are: a list written as `[a, b]` stays that way instead of turning into a block list, and comments in the block stay. A note with Windows line endings keeps them. Empty fields now appear as `title:` instead of `title: ""`; the plugin reads both the same. If the block is not closed, the note is left as it is and the plugin says so.

### Fixed

- **A book note with Windows line endings keeps one line ending when the cover path or the cover prompt is written, and when notes are consolidated into a folder.** The line after the closing `---` used to end with a plain line break in the middle of a note that otherwise ends its lines with Windows line endings, and a consolidated folder note mixed both. This is an edge case (such notes come from Windows sync); notes with plain line breaks are unchanged.

## [0.7.0] — 2026-10-24

### Fixed

- **A cover key written as a list or a multi-line block no longer leaves its old lines behind.** Setting the cover path or the cover prompt replaces the whole entry; before, the continuation lines stayed under the new value and damaged the note. If the key is a block scalar (`cover: |`) or the front matter block is not closed, the note is left as it is instead of being rewritten.
- **A `cover:` indented inside another structure is left alone.** The plugin used to rewrite it as if it were the book's cover key; it now appends its own key to the block.
- **A key written in another case (`Cover:`) is replaced, not duplicated.** The key found in the note is the one that is written; with both an English and a German key present the one the plugin reads is replaced.
- **In a note with Windows line endings, the added cover line ends with a Windows line ending too.** (The line after the closing `---` still ends with a plain line break; that is not changed here.)

### Added

- **The empty sidebar now says how to start a book.** With no note open, a second line under "Open a note to export it as EPUB." names the command to run: "Or turn a note into a book note: run the command “Insert book frontmatter into note”." (also in German). It is a sentence, not a button.

### Changed

- **The cover path and the cover prompt in the book's front matter are no longer always put in quotation marks.** They are quoted only where YAML needs it (a wikilink, a colon, a `#`, a leading dash, text that looks like a number or `true`): `cover_prompt: a marsh at dusk` instead of `cover_prompt: "a marsh at dusk"`. A prompt that reads as a number to a YAML parser (such as `1e5`) is no longer kept as text.
- **Line breaks in the cover prompt become blanks** before it is written into the front matter, so a multi-line prompt from the dialog stays one value.

- Internal only, nothing changes for readers: the Kit pins move from obsidian-kit 0.60.2 to 0.67.1 and from code-kit 0.27.1 to 0.36.0. Of the modules this plugin uses, only the "Share" export changed: it now rejects a file name made of `.` or `..` with blanks around it (`.. `), which the plugin never produces because every export name ends in `.epub`. The vendored CRC-32, file-name template, language, settings and vault-path modules are unchanged apart from their origin header. The Kit's front matter modules (`frontmatter`, `frontmatter-patch`) and `rel-path` are vendored but not used yet.

## [0.6.0] — 2026-10-14

### Added

- Settings, "Custom folder": the field now suggests the vault's folders while you type (it was a bare text field).
- Settings: the "Output destination" setting explains the options, including what "Share" leaves behind (a hidden `.epub-export` folder). A new "Cover generation" row says whether the "Generate cover" command and button are available, and if not, that they need the Local Image Generator plugin.

### Changed

- **"Share" no longer deletes files you put into `.epub-export`.** Before every export that hidden folder was emptied without asking. Now your own earlier exports (`.epub` files) are replaced silently, and any other file or folder in it is deleted only after you answer a question; if you say no, it stays and the export still runs. If sharing fails, you get a message instead of nothing.

- Internal only, nothing changes for readers: the Kit pins move to obsidian-kit 0.60.2 and code-kit 0.27.1; the vendored modules change only in their origin header. The CRC-32 of the EPUB zip writer and the file-name cleaning (`sanitizeBase`, fallback "Untitled") now come from the shared code-kit modules `crc32` and `filename-template` instead of local copies; both behave exactly as before. The `i18n` and `settings` modules move from obsidian-kit to code-kit with unchanged exports. The vendored settings helper gains `installTabRefreshOnOpen` (not used here).

## [0.5.1] — 2026-10-03

### Added

- The GitHub release now also carries a ready-to-unpack `epub-exporter.zip` (the plugin folder with `main.js`, `manifest.json` and `styles.css`) and a `checksums.sha256` file. For a manual install, download the zip and unpack it into `.obsidian/plugins/` instead of creating the folder and saving three files by hand.

### Changed

- The changelog is now written entirely in English.
- Internal design notes moved out of the repository; the user documentation is unchanged.

## [0.5.0] — 2026-09-26

### Added

- **Help row at the very top of the settings** with buttons for the documentation and the issue tracker (taken over from Kit 0.43.0).

## [0.4.0] — 2026-09-02

### Added

- **Cover images can now be generated when the "Local Image Generator" plugin is installed and active.** For a book note, the side panel shows a "Generate cover image" button (and a command of the same name); a dialog asks what the image should show and suggests something based on title and author. The result is **saved as a file next to the book note** and `cover:` points to it — so the cover is visible in reading mode, stays the same across exports and can be replaced by hand at any time. The description is stored in the note as `cover_prompt:`, so the next run starts from it.

  The dialog only offers what the image generator can actually do: the size selection comes from its reported capabilities and is omitted where there is only one size. If the plugin is missing or reports itself as not ready, the button does not appear at all.


## [0.3.2] — 2026-08-30

### Changed

- **The "Custom folder" setting now tolerates typed slash noise.** It is a free text field, and until now its value reached the vault with only leading and trailing slashes cleaned up. Backslashes now become `/`, and repeated inner slashes are collapsed — `Export\Bücher` and `Export//Bücher` both yield `Export/Bücher`, i.e. the form that Obsidian's vault adapter expects. From `obsidian-kit` 0.27.0 (`pure/vault-path.ts`).

## [0.3.1] — 2026-08-14

### Fixed

- The settings now look the same on all supported Obsidian versions. On versions before 1.13, the fallback view hid the "Custom folder" row unless the output target was already set to it — from 1.13 on it was always visible. Both views now read the same settings definition.

### Changed

- The README is now in English (`README.md`); the German version sits next to it as `README.de.md`.
- The README now documents the frontmatter fields of the book note for the first time, including their German aliases (`titel`, `autor`, `sprache`, `verlag`, …), as well as how the export works. The description of the settings was factually wrong — it named options for images and code blocks that do not exist — and now lists the settings that actually exist with their default values.

## [0.3.0] — 2026-07-24

### Added

- Chapters can be reordered in the sidebar by dragging or with `Alt+↑/↓`; the new order is written immediately into the embed spine of the book note.
- The chapter list now also updates when embeds are changed directly in the open book note.

## [0.2.0] — 2026-07-23

### Added

- **Consolidate into folder:** A book note is turned into a self-contained folder (book note + numbered chapter files + `_assets/`). A confirmation dialog chooses whether chapters are copied or moved and how many images are taken along (all · cover only · none); the defaults are set in the settings. Available via command, sidebar button and right-click on the book note.
- **Import folder as book:** A folder of Markdown files becomes a book note (folder note) with an embed spine sorted by file name — via right-click on the folder, without changing the existing files.

## [0.1.1] — 2026-07-23

### Changed

- Declarative settings API (`getSettingDefinitions()`): From Obsidian 1.13 on, the plugin settings appear in the settings search. The `display()` variant is kept as a fallback for Obsidian < 1.13.

## [0.1.0] — 2026-07-20

### Added

- Export of a note as EPUB3 — with the book note as single source of truth: frontmatter carries the metadata, ordered `![[embeds]]` form the chapter spine.
- Sidebar as hub view: book overview, chapter list, export with one click.
- Four output targets, cover image, internal links, images, code blocks.
- `chapter_title` override and `epub_exclude` per chapter.
- Book language German/English, follows the Obsidian UI language.
- Dependency-free engine: own store-only ZIP writer, own DOM→XHTML conversion.
