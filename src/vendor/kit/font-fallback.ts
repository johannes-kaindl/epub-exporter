// vendored from obsidian-kit@0.149.0, src/pure/font-fallback.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Eine Schriftliste, die in eine eigenständige Datei geschrieben wird (HTML, EPUB), endet in einer allgemeinen Familie, damit ein Gerät ohne die Schrift nicht auf seine Standardschrift
 *  (oft eine Serifenschrift) fällt. Endet die Liste schon so, bleibt sie, wie sie ist. */

const ENDS_GENERIC = /(?:^|,)\s*(?:serif|sans-serif|monospace|cursive|fantasy|system-ui)\s*$/;

export function withGenericFamily(list: string, generic: "serif" | "sans-serif" | "monospace"): string {
  return ENDS_GENERIC.test(list) ? list : `${list}, ${generic}`;
}
