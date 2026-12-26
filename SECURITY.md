# Security Policy

## Supported Versions

Security updates are provided for the most recently released version of EPUB Exporter. Older versions do not receive backported fixes; please update to the latest release.

| Version | Supported |
| ------- | --------- |
| Latest release | :white_check_mark: |

## Reporting a Vulnerability

Please do **not** report security vulnerabilities through public issues. Report them privately by email to **code@jkaindl.de** (PGP-encrypted mail is welcome). You will receive a prompt acknowledgement and updates as the fix progresses.

## Data Handling / Scope

EPUB Exporter turns notes into EPUB files on your device:

- **Reads** the notes, images and attachments of the book you export, and theme files you chose.
- **No network access of its own.** The plugin makes no requests; a picture from the web is not embedded, the book has a link in its place. On a computer the plugin also keeps Obsidian from loading web addresses while it draws your notes for the book. **On an iPhone this does not work for ordinary web pictures:** one written as `![](https://…)`, in the note itself or in an embedded note, was still requested while the note was drawn (5 of 5 runs each on an iPhone, 2026-12-25), so its server learns of the export. The picture is not in the book. One written as an `<img>` tag in the note itself was not requested (0 of 5). iPad is not measured. On a computer, a Mermaid diagram that could load something from the web stays as code in the book, also in an embedded note (measured with 28 diagrams, no request); diagrams are not measured on iPhone and iPad. Further limits: a YouTube or X address and some raw HTML (the `poster` of a video, a web address in a `style` attribute, the `background` of a table, an `<image>`, `<feImage>` or `mask` in an SVG, an `<iframe>`) inside an *embedded* note still load once while it is drawn.
- **Writes the EPUB** to the output destination you set (beside the note, attachment folder, custom folder, or a hidden `.epub-export` folder for sharing). A file of the same name there is replaced; anything else in `.epub-export` is deleted only after you confirm.
- **Changes notes only on your action:** inserting book front matter, a cover (image file plus the `cover` property), reordering chapters in the sidebar, *Consolidate book to folder* (copies or, if you choose, moves chapter notes into a new folder), a working copy of a folder, *Create book note from folder*, writing `epub_order`/`epub_exclude` (originals only after a confirmation), and dragging in the *EPUB chapters* view (`epub_order`, `epub_chapter`; only in a base the plugin created, and after a confirmation outside the working directory). Front matter is changed line by line; the rest of a note stays as it was.
- **Deletes nothing permanently** except its own earlier export files in `.epub-export`; a leftover working-copy helper folder goes to the trash.
- **Settings file.** If `data.json` in the plugin folder cannot be read when the plugin loads, the plugin does not start and leaves the file as it is. Only when you choose *Start over with default settings* does it rename the file to `data-unreadable-<checksum>.json` in the same folder and begin with default settings; synced devices get these settings too. If the file is damaged while the plugin runs, the plugin keeps the settings it has, and the next save replaces the damaged file.
- **Cover generation** uses the Local Image Generator plugin if it is installed; what that plugin sends and where is its own setting.
- **No telemetry, no analytics, no remote logging.**

If you have questions about the plugin's data handling beyond what is described here, the same private contact applies.
