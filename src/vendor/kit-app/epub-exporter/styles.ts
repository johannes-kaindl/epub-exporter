// vendored from obsidian-kit@0.164.3, src/apps/epub-exporter/styles.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Die eigenen Regeln der App (Welle 42, gehoben aus epub-exporter@1bb007b `styles.css`; nur Theme-Variablen, UI-STANDARD §3). Das Kit injiziert kein CSS: das Plugin erzeugt seine `styles.css`
 *  aus dieser Konstante und den `*_CSS`-Konstanten der vendorten Bausteine (`STATUS_INDICATOR_CSS`, `RENDER_NOTE_CSS`, `SETTING_BODY_HOST_CSS`, `THEME_SETTINGS_CSS`, `SETTINGS_OVERVIEW_CSS`); sein Verdrahtungstest vergleicht beide. Reines Literal. */
export const EPUB_EXPORTER_CSS = `/* EPUB Exporter — sidebar (Plan 4). Theme-neutral: leans on Obsidian variables. */
.epub-exporter-sidebar {
  padding: 0.75rem;
  display: flex;
  flex-direction: column;
  gap: 0.6rem;
}
.epub-sb-header {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-weight: var(--font-semibold);
}
.epub-sb-icon {
  display: inline-flex;
  color: var(--text-muted);
}
.epub-sb-title {
  font-size: var(--font-ui-small);
  color: var(--text-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}
.epub-sb-subtitle {
  font-size: var(--font-ui-medium);
  font-weight: var(--font-semibold);
}
.epub-sb-empty {
  color: var(--text-muted);
  font-size: var(--font-ui-small);
}
.epub-sb-chapters-label {
  font-size: var(--font-ui-smaller);
  color: var(--text-muted);
  margin-top: 0.2rem;
}
.epub-sb-chapters {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}
.epub-sb-chapter {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: var(--font-ui-small);
  border-top: 2px solid transparent;
}
.epub-sb-chapter-status {
  display: inline-flex;
  color: var(--text-success);
}
.epub-sb-chapter.is-missing .epub-sb-chapter-status {
  color: var(--text-error);
}
.epub-sb-chapter.is-missing .epub-sb-chapter-title {
  color: var(--text-muted);
  text-decoration: line-through;
}
.epub-sb-warning {
  font-size: var(--font-ui-smaller);
  color: var(--text-error);
}
.epub-board {
  display: flex;
  flex-direction: column;
  gap: var(--size-4-2);
  height: 100%;
  overflow: auto;
  padding: var(--size-4-3);
}
.epub-board-hint {
  font-size: var(--font-ui-small);
  color: var(--text-muted);
}
.epub-board-folder {
  font-weight: var(--font-semibold);
  overflow-wrap: anywhere;
}
.epub-board-error {
  color: var(--text-error);
}
.epub-board-columns {
  display: flex;
  align-items: flex-start;
  gap: var(--size-4-3);
}
.epub-board-column {
  flex: 0 0 14rem;
  display: flex;
  flex-direction: column;
  gap: var(--size-4-1);
  min-height: 8rem;
  padding: var(--size-4-2);
  border-radius: var(--radius-m);
  background: var(--background-secondary);
}
.epub-board-column-title {
  font-weight: var(--font-semibold);
  font-size: var(--font-ui-small);
  overflow-wrap: anywhere;
}
.epub-board-card {
  padding: var(--size-4-2);
  border: 1px solid var(--background-modifier-border);
  border-radius: var(--radius-s);
  background: var(--background-primary);
  overflow-wrap: anywhere;
}
.epub-board-card[draggable="true"] {
  cursor: grab;
}
.epub-board-card:focus-visible {
  outline: 2px solid var(--interactive-accent);
}
.epub-board-column.is-drop-target,
.epub-board-card.is-drop-target {
  outline: 2px dashed var(--interactive-accent);
}
.epub-sb-btn {
  margin-top: 0.2rem;
}
.epub-consolidate-modal .epub-consolidate-summary { color: var(--text-muted); }
.epub-consolidate-modal .epub-consolidate-warning { color: var(--text-warning); }

.epub-sb-chapter-grip {
  display: flex;
  align-items: center;
  color: var(--text-faint);
  cursor: grab;
}

.epub-sb-chapter[draggable="true"]:active {
  cursor: grabbing;
}

.epub-sb-chapter.is-dragging {
  opacity: 0.5;
}

.epub-sb-chapter.is-drop-target {
  border-top: 2px solid var(--interactive-accent);
}

.epub-sb-chapter:focus-visible {
  outline: 1px solid var(--interactive-accent);
  outline-offset: -1px;
}

/* Ordnermodus: Baum-Vorschau. Die Einrückung steht in Attributregeln (data-depth), nie in einem JS-Style;
   ab Tiefe 6 bleibt sie stehen (das Panel ist schmal). Der Zustand der Arbeitskopie steckt im Text, in
   aria-pressed und in der Schriftstärke, nie in der Farbe allein. */
.epub-sb-action-close {
  margin-inline-start: auto;
}
.epub-sb-source,
.epub-sb-hint,
.epub-sb-copy-note {
  font-size: var(--font-ui-smaller);
  color: var(--text-muted);
  overflow-wrap: break-word;
}
.epub-sb-tree {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.15rem;
}
.epub-sb-row {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: var(--font-ui-small);
}
.epub-sb-row-icon,
.epub-sb-hidden-icon {
  display: inline-flex;
  color: var(--text-muted);
}
.epub-sb-row-title {
  overflow-wrap: anywhere;
}
.epub-sb-row[data-depth="1"] { padding-inline-start: calc(var(--size-4-4) * 1); }
.epub-sb-row[data-depth="2"] { padding-inline-start: calc(var(--size-4-4) * 2); }
.epub-sb-row[data-depth="3"] { padding-inline-start: calc(var(--size-4-4) * 3); }
.epub-sb-row[data-depth="4"] { padding-inline-start: calc(var(--size-4-4) * 4); }
.epub-sb-row[data-depth="5"] { padding-inline-start: calc(var(--size-4-4) * 5); }
.epub-sb-row[data-depth="6"] { padding-inline-start: calc(var(--size-4-4) * 6); }
.epub-sb-hidden {
  display: flex;
  align-items: center;
  gap: 0.4rem;
  font-size: var(--font-ui-smaller);
  color: var(--text-muted);
}
.epub-sb-action-copy-toggle[aria-pressed="true"] {
  font-weight: var(--font-semibold);
}

/* Cover-Dialog. Die Statuszeile ist der Status-Indikator des Kits (UI-STANDARD §8): der Zustand steckt in Klasse,
   Icon UND Farbe — nie in der Farbe allein (WCAG 1.4.1). Die Regeln dazu kommen aus STATUS_INDICATOR_CSS. */
.epub-cover-modal .epub-cover-warning { color: var(--text-warning); }
.epub-cover-modal .epub-cover-prompt { width: 100%; resize: vertical; }
.epub-cover-status { margin-top: var(--size-4-2); }
`;
