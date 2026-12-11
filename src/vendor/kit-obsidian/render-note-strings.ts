// vendored from obsidian-kit@0.149.0, src/obsidian/render-note-strings.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { RenderNoteFinding } from "./render-note";

// Die Befundtexte von `render-note` (Welle 40, kw40b Teil C; Task „render-note — Befundtexte als Kit-Baustein“). Vorher stand die Zuordnung Befund → Schlüssel und Argumente samt den sieben Sätzen
// zweimal wortgleich da: hypertext-exporter `src/obsidian/render.ts:41-62` (`translateRenderFinding`, `Finding` mit Code und Argumenten) und `src/i18n/strings.ts:126-133, 157, 307-314, 338` (EN und DE),
// epub-exporter `src/obsidian/deps.ts:78-89` (`renderFindingMessage`, `t(key, …)`) mit denselben Texten in `src/i18n/strings.ts:127-133, 262-268`. Hier steht beides einmal:
//  - `RENDER_NOTE_STRINGS_EN` / `_DE`: ein Satz je Befundart, `{0}`, `{1}` als Platzhalter in der Reihenfolge der Träger (`resolveRenderNoteStrings` überschreibt je Schlüssel, `lang: "de"` wählt Deutsch).
//  - `renderNoteFindingParts(f)`: Befund → `{ key, args }`, die Zuordnung, die beide Träger kopiert hatten. Wer eigene Befundstrukturen mit Code und Argumenten führt (hypertext-exporter), nimmt die Argumente
//    und bildet den Schlüssel auf seinen Code ab.
//  - `renderNoteFindingMessage(f, strings?)`: der fertige Satz (epub-exporter, paperize).
// Die Sätze sind die der Träger, Wort für Wort (die Fassungen waren gleich; das deutsche „Zeichnen“ und „Zeichner“ steht so in beiden). Eine Abweichung seit Welle 46: die deutschen Sätze enden jetzt wie die
// englischen auf einen Punkt (vorher ohne, ohne benannten Grund; `windowHidden` hatte ihn schon). Wo ein Satz mit einem Wert endet (`failed`, `embedMissing`), folgt keiner.
// Nicht hier: `window-hidden` als Fehlerstufe (die Schwere entscheidet der Träger), die Befundarten der Träger selbst (`placeholder-lost`, `embed.outside`, `embed.missing-section`).

/** Ein Satz je Befundart von `render-note`; `{0}`, `{1}` stehen für die Argumente von `renderNoteFindingParts`. */
export interface RenderNoteStrings {
  /** `{0}` = Frist in ms. */
  timeout: string;
  /** `{0}` = Meldung des Renderers. */
  failed: string;
  /** `{0}` = nicht gezeichnete Diagramme, `{1}` = erwartete. */
  mermaidMissing: string;
  /** `{0}` = Wartezeit in ms, `{1}` = übrig gebliebene Platzhalter. */
  notSettled: string;
  windowHidden: string;
  /** `{0}` = Pfad der Zielnotiz, `{1}` = Wartezeit in ms. */
  metadataNotReady: string;
  /** `{0}` = `src` der Einbettung. */
  embedMissing: string;
}

export type RenderNoteStringsOverride = Partial<RenderNoteStrings> & { lang?: "en" | "de" };

export const RENDER_NOTE_STRINGS_EN: RenderNoteStrings = {
  timeout: "Rendering was not finished after {0} ms; the note may be incomplete.",
  failed: "The renderer reported an error: {0}",
  mermaidMissing: "{0} of {1} diagrams were not drawn.",
  notSettled: "After {0} ms there was still no final result ({1} placeholders, such as “Loading”); the block may be empty or unfinished.",
  windowHidden: "The Obsidian window is hidden. Do not minimize the Obsidian window while the export runs.",
  metadataNotReady: "Obsidian had not indexed the embedded note {0} after {1} ms; an embedded section of it may show the whole note.",
  embedMissing: "Embed without a target: {0}",
};

export const RENDER_NOTE_STRINGS_DE: RenderNoteStrings = {
  timeout: "Zeichnen nach {0} ms nicht fertig; die Notiz kann unvollständig sein.",
  failed: "Der Zeichner meldete einen Fehler: {0}",
  mermaidMissing: "{0} von {1} Diagrammen wurden nicht gezeichnet.",
  notSettled: "Nach {0} ms stand noch kein Endergebnis da ({1} Platzhalter, etwa „Loading“); der Block kann leer oder unfertig sein.",
  windowHidden: "Das Obsidian-Fenster ist verdeckt. Obsidian-Fenster nicht minimieren, solange der Export läuft.",
  metadataNotReady: "Obsidian hatte die eingebettete Notiz {0} nach {1} ms noch nicht indiziert; ein eingebetteter Abschnitt von ihr zeigt vielleicht die ganze Notiz.",
  embedMissing: "Einbettung ohne Ziel: {0}",
};

/** Die Texte von `lang` (EN ohne Angabe), Feld für Feld überschrieben; ein Feld mit `undefined` überschreibt nicht. */
export function resolveRenderNoteStrings(override?: RenderNoteStringsOverride): RenderNoteStrings {
  const base = override?.lang === "de" ? RENDER_NOTE_STRINGS_DE : RENDER_NOTE_STRINGS_EN;
  if (!override) return base;
  const { lang: _lang, ...fields } = override;
  return { ...base, ...(Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<RenderNoteStrings>) };
}

/** Der Schlüssel in `RenderNoteStrings` und die Argumente (Reihenfolge wie `{0}`, `{1}`) zu einem Befund. `mermaid-missing` trägt die Zahl der **fehlenden** Diagramme (`expected - drawn`) zuerst. */
export function renderNoteFindingParts(f: RenderNoteFinding): { key: keyof RenderNoteStrings; args: (string | number)[] } {
  switch (f.kind) {
    case "render-timeout": return { key: "timeout", args: [f.ms] };
    case "render-failed": return { key: "failed", args: [f.message] };
    case "mermaid-missing": return { key: "mermaidMissing", args: [f.expected - f.drawn, f.expected] };
    case "not-settled": return { key: "notSettled", args: [f.ms, f.placeholders] };
    case "window-hidden": return { key: "windowHidden", args: [] };
    case "metadata-not-ready": return { key: "metadataNotReady", args: [f.target, f.ms] };
    case "embed-missing": return { key: "embedMissing", args: [f.target] };
  }
}

/** Der Satz zu einem Befund. Ein Argument mit `$&` oder `$1` bleibt wörtlich (kein Ersatzmuster). */
export function renderNoteFindingMessage(f: RenderNoteFinding, strings?: RenderNoteStringsOverride): string {
  const { key, args } = renderNoteFindingParts(f);
  return resolveRenderNoteStrings(strings)[key].replace(/\{(\d+)\}/g, (_, i: string) => String(args[Number(i)] ?? ""));
}
