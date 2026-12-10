// vendored from obsidian-kit@0.142.0, src/apps/epub-exporter/core/output-path.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { resolveOutputPath as kitResolveOutputPath, type OutputDestination } from "../../../kit/output-target";
import { sanitizeBase as sanitizeBaseKit } from "../../../kit/filename-template";

export type { OutputDestination };

/** Dateiname ohne Pfad- und Sonderzeichen; leer wird „Untitled“. Die Regel selbst liegt im Kit
 *  (`sanitizeBase`, code-kit `filename-template`), hier steht nur der Fallback. */
export function sanitizeBase(name: string): string {
  return sanitizeBaseKit(name, "Untitled");
}

/** Der Vault-Pfad des EPUB (`null` für `share`); die Zusammensetzung liegt im Kit (`pure/output-target`), hier steht die Endung. */
export function resolveOutputPath(
  dest: OutputDestination,
  opts: { noteDir: string; baseName: string; customFolder: string; attachmentPath: string }
): string | null {
  return kitResolveOutputPath(dest, { ...opts, extension: ".epub" });
}
