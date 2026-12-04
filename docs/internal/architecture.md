# Aufbau von epub-exporter

Modul-Layout und Kernmodell. Das Warum steht in `docs/internal/decisions.md`, die Regeln im Kern (`AGENTS.md`), die Fallstricke unter `.claude/rules/`.

## Schichten

- `src/core/*` ist pur, Obsidian-frei und node-testbar. `src/obsidian/*` ist die Runtime-Shell, die die Obsidian-API berührt. `src/vendor/kit/*` ist die vendorte pure Kit-Schicht (`i18n`, `settings`, `vault-path`, `filename-template`, `crc32`), `src/vendor/kit-obsidian/*` die Obsidian-gekoppelte (`confirm`, `folder-suggest`, `help-setting`, `settings_walker`, `share-export`). Den verbindlichen Stand nennen die `VENDOR.json`, nicht diese Aufzählung.
- `npm run check:pure` erzwingt, dass `src/core` und `src/vendor/kit` **kein** `obsidian` importieren (das Muster fängt beide Quote-Stile bei `from`-Importen, nicht `import()` oder `require`). Ausdrücklich **nicht** geprüft wird `src/vendor/kit-obsidian/`: dieser Ordner importiert `obsidian` bestimmungsgemäß und liegt genau deshalb getrennt (Begründung in `src/vendor/kit-obsidian/VENDOR.json`).

## Engine: einfacher als PDF

EPUB ist XHTML+CSS im ZIP; Obsidian rendert Markdown selbst zu HTML. Kern ist `dom-to-xhtml.ts` (Schwester zu paperizes `dom-to-ir`, gleiche graceful-degradation: Unbekanntes wird vereinfacht, nicht abgebrochen; der Zähler treibt die Sammel-Notice), und `epub-builder.ts`, der das Archiv mit dem store-only ZIP-Bau aus code-kit `zip` schreibt (mimetype zuerst). Vor der Übersetzung friert `deps.ts` den gezeichneten Baum mit `freezeRenderedDom` ein (Canvas wird Bild, Notiz-Einbettungen werden Blöcke); die Bilder sammelt `book-assembler.ts` über code-kit `media-registry` (ein Eintrag je Inhalt, Pfad `media/<hash>.<ext>`).

## Kernmodell „Buch-Note als SSOT“

`frontmatter.ts` (DE/EN-Aliase, `isBookNote`, `BOOK_FRONTMATTER_TEMPLATE`) und `spine-parser.ts` (`parseEmbedSpine`/`sortFolderChapters`). Der **Entry-Point** bestimmt den Modus (Buch-Note / Einzelnote / Ordner), es gibt **keinen** globalen Modus-Schalter. `chapter_title` und `epub_exclude` sind je-Kapitel-Verfeinerung, keine Auswahl.

## Ordner als Buch

`src/core/folder-tree.ts` baut aus der flachen Pfadliste aller `.md`-Dateien unter dem Ordner den Baum (`buildBookTree`, `flattenPages`, `fileInputFromNote`): Namensregel, Einleitungsseiten, Titel, Ausblenden. Die Namens- und Überschriftsfunktionen kommen vendort aus dem code-kit (`name-order`, `heading-title`, `split-list`, `folder-scope`), ebenso die Linkauflösung `link-resolver` (voller Pfad statt Dateiname; `rel-path` und `vault-path` tragen sie). `Book.toc` (`TocEntry`, `src/core/model.ts`) ist das verschachtelte Inhaltsverzeichnis, das `epub-builder.ts` als verschachtelte `<ol>` in `nav.xhtml` und als verschachtelte `navPoint` in `toc.ncx` schreibt; fehlt es, bleibt das Verzeichnis flach wie zuvor. `book-assembler.ts` hat zwei Quellen: Notiz (Buch-Notiz oder Einzelnote) und Ordner (`BookSource.kind`); `listFolderNotes` in `deps.ts` läuft rekursiv.

Die Arbeitskopie teilt sich: `src/core/work-copy.ts` ist pur (`workCopyPath` mit den Verweigerungsgründen, `planWorkCopy`), `src/obsidian/work-copy.ts` trägt den Vault-Zugriff über einen Port (`executeWorkCopy` mit Hilfsordner und Umbenennen, `collectVaultEntries`). `src/main.ts` hält die Ordner-Auswahl (`folderSelection`), registriert den einen Menüeintrag und das `rename`-Ereignis und verdrahtet die Handler des Ordnermodus; die Sidebar zeichnet ihn in `sidebar-render.ts` (Kontext `folder`, `FolderPreview` aus `sidebar-model.ts`), die Vorschau liest `buildFolderSnapshot` in `sidebar-bridge.ts` mit denselben Lesungen wie der Export.

## Export-Kern und Befehle am Obsidian-CLI

`book-assembler.ts` trennt Planen und Zeichnen: `planBook` liest nur (welche Kapitel, welche fehlenden Einbettungen), `assembleBook` zeichnet diesen Plan. `src/obsidian/export.ts` ist der Export mit Ergebnis und ohne Meldung (`planExport`, `previewDestination`, `runExport`, `exportBook`); die Oberfläche (`main.ts`) sagt ihre Meldungen aus dem Ergebnis. `src/obsidian/cli.ts` beschreibt die Aktionen für die Kit-Hilfe `cli-actions` (angemeldet in `onload`) und übersetzt nur Parameter und Antworten; die Antworten sind englisch und laufen nicht über die i18n. Der Probelauf ruft für den Anhangordner nie selbst `fileManager.getAvailablePathForAttachment`, denn der Aufruf legt einen fehlenden Ordner an (gelesen im App-Bundle 1.16.0); er geht über `peekAttachmentPath` aus obsidian-kit.

## Sidebar

Ein kontextsensitives Panel: pure Render-Funktion (`sidebar-render.ts`, `sidebar-model.ts`) getrennt vom `ItemView`-Mount (`hub-view.ts`), Brücke zur Obsidian-Schicht in `sidebar-bridge.ts`. Gotchas: `.claude/rules/sidebar.md`.

## Tests

`tests/mocks/obsidian.ts` ist ein minimaler Obsidian-Stand-in (`makeFakeEl`, `ItemView`, `PluginSettingTab`/`Setting`-Stubs), per vitest `resolve.alias` eingebunden: `src/`-Code, der `"obsidian"` importiert, ist node-testbar. Der Mock ist test-only, nie aus `src/` importiert. Ein Parity-Test hält die EN/DE-Key-Mengen in `src/i18n/strings.ts` gleich.
