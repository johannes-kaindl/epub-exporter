---
plugin: epub-exporter
bereich: internal
summary: "Modul-Layout und Kernmodell von epub-exporter."
---

# Aufbau von epub-exporter

Modul-Layout und Kernmodell. Das Warum steht in `docs/internal/decisions.md`, die Regeln im Kern (`AGENTS.md`), die Fallstricke unter `.claude/rules/`.

## Schichten

- Der ganze Code liegt seit Welle 42 als App in obsidian-kit (`src/apps/epub-exporter/`) und wird über `tools/kit-sync.json` nach `src/vendor/kit-app/epub-exporter/` vendort; im Plugin steht nur `src/main.ts`, das `mountEpubExporter(plugin)` ruft. Die App hängt `settings`, `folderSelection`, `loadSettings`, `saveSettings`, `refreshHub`, `openHub` und `makeBridge` ans Plugin-Objekt (`EpubExporterSeam`), weil GUI-Smoke, Naht-Lauf und Bild-Treiber dort zugreifen. Dateinamen ohne Pfad meinen unten Dateien der App.
- `core/` ist pur, Obsidian-frei und node-testbar. `obsidian/` ist die Runtime-Shell. `src/vendor/kit/*` ist die vendorte pure Kit-Schicht, `src/vendor/kit-obsidian/*` die Obsidian-gekoppelte. Den verbindlichen Stand nennen die `VENDOR.json`, nicht eine Aufzählung hier.
- `npm run check:pure` erzwingt, dass `core/` der vendorten App und `src/vendor/kit` **kein** `obsidian` importieren (das Muster fängt beide Quote-Stile bei `from`-Importen, nicht `import()` oder `require`). Ausdrücklich **nicht** geprüft wird `src/vendor/kit-obsidian/`: dieser Ordner importiert `obsidian` bestimmungsgemäß und liegt genau deshalb getrennt (Begründung in `src/vendor/kit-obsidian/VENDOR.json`).

## Engine: einfacher als PDF

EPUB ist XHTML+CSS im ZIP; Obsidian rendert Markdown selbst zu HTML. Kern ist `dom-to-xhtml.ts` (Schwester zu paperizes `dom-to-ir`, gleiche graceful-degradation: Unbekanntes wird vereinfacht, nicht abgebrochen; der Zähler treibt die Sammel-Notice), und `epub-builder.ts`, der das Archiv mit dem store-only ZIP-Bau aus code-kit `zip` schreibt (mimetype zuerst). Vor der Übersetzung friert `deps.ts` den gezeichneten Baum mit `freezeRenderedDom` ein (Canvas wird Bild, Notiz-Einbettungen werden Blöcke); die Bilder sammelt `book-assembler.ts` über code-kit `media-registry` (ein Eintrag je Inhalt, Pfad `media/<hash>.<ext>`).

## Kernmodell „Buch-Note als SSOT“

`frontmatter.ts` (DE/EN-Aliase, `isBookNote`, `BOOK_FRONTMATTER_TEMPLATE`) und `spine-parser.ts` (`parseEmbedSpine`/`sortFolderChapters`). Der **Entry-Point** bestimmt den Modus (Buch-Note / Einzelnote / Ordner), es gibt **keinen** globalen Modus-Schalter. `chapter_title` und `epub_exclude` sind je-Kapitel-Verfeinerung, keine Auswahl.

## Ordner als Buch

`core/folder-tree.ts` baut aus der flachen Pfadliste aller `.md`-Dateien unter dem Ordner den Baum (`buildBookTree`, `flattenPages`, `fileInputFromNote`): Namensregel, Einleitungsseiten, Titel, Ausblenden. Die Namens- und Überschriftsfunktionen kommen vendort aus dem code-kit (`name-order`, `heading-title`, `split-list`, `folder-scope`), ebenso die Linkauflösung `link-resolver` (voller Pfad statt Dateiname; `rel-path` und `vault-path` tragen sie). `Book.toc` (`TocEntry`, `core/model.ts`) ist das verschachtelte Inhaltsverzeichnis, das `epub-builder.ts` als verschachtelte `<ol>` in `nav.xhtml` und als verschachtelte `navPoint` in `toc.ncx` schreibt; fehlt es, bleibt das Verzeichnis flach wie zuvor. `book-assembler.ts` hat zwei Quellen: Notiz (Buch-Notiz oder Einzelnote) und Ordner (`BookSource.kind`); `listFolderNotes` in `deps.ts` läuft rekursiv.

Die Arbeitskopie teilt sich: `core/work-copy.ts` ist pur (`workCopyPath` mit den Verweigerungsgründen, `planWorkCopy`), `obsidian/work-copy.ts` trägt den Vault-Zugriff über einen Port (`executeWorkCopy` mit Hilfsordner und Umbenennen, `collectVaultEntries`). `obsidian/app.ts` hält die Ordner-Auswahl (`folderSelection`), registriert den einen Menüeintrag und das `rename`-Ereignis und verdrahtet die Handler des Ordnermodus; die Sidebar zeichnet ihn in `sidebar-render.ts` (Kontext `folder`, `FolderPreview` aus `sidebar-model.ts`), die Vorschau liest `buildFolderSnapshot` in `sidebar-bridge.ts` mit denselben Lesungen wie der Export.

## Export-Kern und Befehle am Obsidian-CLI

`book-assembler.ts` trennt Planen und Zeichnen: `planBook` liest nur (welche Kapitel, welche fehlenden Einbettungen), `assembleBook` zeichnet diesen Plan. `obsidian/export.ts` ist der Export mit Ergebnis und ohne Meldung (`planExport`, `previewDestination`, `runExport`, `exportBook`); die Oberfläche (`obsidian/app.ts`) sagt ihre Meldungen aus dem Ergebnis. `src/obsidian/cli.ts` beschreibt die Aktionen für die Kit-Hilfe `cli-actions` (angemeldet in `onload`) und übersetzt nur Parameter und Antworten; die Antworten sind englisch und laufen nicht über die i18n. Der Probelauf ruft für den Anhangordner nie selbst `fileManager.getAvailablePathForAttachment`, denn der Aufruf legt einen fehlenden Ordner an (gelesen im App-Bundle 1.16.0); er geht über `peekAttachmentPath` aus obsidian-kit.

## Sidebar

Ein kontextsensitives Panel: pure Render-Funktion (`sidebar-render.ts`, `sidebar-model.ts`) getrennt vom `ItemView`-Mount (`hub-view.ts`), Brücke zur Obsidian-Schicht in `sidebar-bridge.ts`. Gotchas: `.claude/rules/sidebar.md`.

## Tests

Die Fachtests liegen in obsidian-kit unter `tests/apps/epub-exporter/` (happy-dom, mit dem eigenen Obsidian-Mock `mocks/obsidian.ts` je Testdatei; `harness.ts` montiert die App an eine Plugin-Klasse). Ein Parity-Test dort hält die EN/DE-Key-Mengen in `strings.ts` gleich. Im Plugin prüft `tests/wiring.test.ts` die Hülle und die erzeugte `styles.css`.
