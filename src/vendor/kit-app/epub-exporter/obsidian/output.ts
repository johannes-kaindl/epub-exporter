// vendored from obsidian-kit@0.149.0, src/apps/epub-exporter/obsidian/output.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App } from "obsidian";
import type { EpubExporterSettings } from "./settings";
import { readOutputTarget, type OutputTarget } from "../../../kit-obsidian/output-destination-setting";
import type { OutputDestination } from "../core/output-path";
import { writeExportOutput } from "../../../kit-obsidian/export-output";
import { getLang, t } from "../../../kit/i18n";
import { SHARE_EXPORT_STRINGS_DE, SHARE_EXPORT_STRINGS_EN } from "../../../kit-obsidian/share-export";

const MIME = "application/epub+zip";

/** The hand-over to another app failed. The kit has already shown its own notice, so the surface says nothing more. */
export class ShareFailedError extends Error {}

/** The output target that applies: the shared value of the Settings Assistant before the own one (kit `readOutputTarget`). Every read at an export or a status goes through here, never to `settings.outputDestination` directly. */
export function outputTarget(app: App, settings: Pick<EpubExporterSettings, "outputDestination" | "customFolder">): OutputTarget {
  return readOutputTarget(app, { destination: settings.outputDestination, folder: settings.customFolder }, "besideNote");
}

export async function writeEpub(
  app: App,
  bytes: Uint8Array,
  dest: OutputDestination,
  ctx: { baseName: string; noteDir: string; customFolder: string; attachmentPath: string }
): Promise<{ savedPath: string | null; replaced: boolean }> {
  // Path, folder, safe replacement of an existing book (never truncated in place) and the share hand-over are the kit's
  // `writeExportOutput`; the notice texts of the hand-over stay ours.
  const base = getLang() === "de" ? SHARE_EXPORT_STRINGS_DE : SHARE_EXPORT_STRINGS_EN;
  const result = await writeExportOutput(app, bytes, {
    destination: dest,
    baseName: ctx.baseName,
    extension: ".epub",
    mime: MIME,
    noteDir: ctx.noteDir,
    customFolder: ctx.customFolder,
    attachmentPath: ctx.attachmentPath,
    fallbackName: "Untitled",
    share: { dir: ".epub-export", strings: { ...base, done: t("notice.shared") } },
  });
  // The share hand-over says its own success and failure; its failure still has to stop the caller (`ShareFailedError`).
  if (!result.ok) throw dest === "share" ? new ShareFailedError(result.message) : new Error(result.message);
  if (result.destination === "share") return { savedPath: null, replaced: false };
  return { savedPath: result.path, replaced: result.replaced };
}
