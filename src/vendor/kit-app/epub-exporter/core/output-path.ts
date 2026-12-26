// vendored from obsidian-kit@0.171.2, src/apps/epub-exporter/core/output-path.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { resolveOutputPath as kitResolveOutputPath, type OutputDestination } from "../../../kit/output-target";
import { sanitizeBase as sanitizeBaseKit } from "../../../kit/filename-template";

export type { OutputDestination };

/** Dateiname ohne Pfad- und Sonderzeichen; leer wird „Untitled“. Die Regel selbst liegt im Kit
 *  (`sanitizeBase`, code-kit `filename-template`), hier steht nur der Fallback. */
export function sanitizeBase(name: string): string {
  // No leading dot: Obsidian does not index hidden paths, and `createExclusive` throws on them.
  // Nach der Bereinigung: sie kann erst einen Punkt nach vorn holen (`".NET" in Action`, `/.NET`).
  return sanitizeBaseKit(name, "Untitled").replace(/^[.\s]+/, "") || "Untitled";
}

/** Der Vault-Pfad des EPUB (`null` für `share`); die Zusammensetzung liegt im Kit (`pure/output-target`), hier steht die Endung. */
export function resolveOutputPath(
  dest: OutputDestination,
  opts: { noteDir: string; baseName: string; customFolder: string; attachmentPath: string }
): string | null {
  return kitResolveOutputPath(dest, { ...opts, extension: ".epub" });
}
