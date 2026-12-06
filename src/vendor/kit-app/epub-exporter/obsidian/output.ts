// vendored from obsidian-kit@0.135.0, src/apps/epub-exporter/obsidian/output.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App } from "obsidian";
import type { EpubExporterSettings } from "./settings";
import { readOutputTarget, type OutputTarget } from "../../../kit-obsidian/output-destination-setting";
import { ensureDir } from "../../../kit/ensure-dir";
import { OutputDestination, resolveOutputPath, sanitizeBase } from "../core/output-path";
import { getLang, t } from "../../../kit/i18n";
import { SHARE_EXPORT_STRINGS_DE, SHARE_EXPORT_STRINGS_EN, shareExport } from "../../../kit-obsidian/share-export";
import { vaultDirname } from "../../../kit/vault-path";

const MIME = "application/epub+zip";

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
  const adapter = app.vault.adapter;
  const safe = `${sanitizeBase(ctx.baseName)}.epub`;

  if (dest === "share") {
    // Writing, clearing the hidden folder (own old exports silently, anything else only after a question) and the
    // hand-over (share sheet, else the default app) are the kit's `shareExport`; the notice texts stay ours.
    const base = getLang() === "de" ? SHARE_EXPORT_STRINGS_DE : SHARE_EXPORT_STRINGS_EN;
    await shareExport(app, bytes, { dir: ".epub-export", fileName: safe, mime: MIME, strings: { ...base, done: t("notice.shared") } });
    return { savedPath: null, replaced: false };
  }

  const path = resolveOutputPath(dest, {
    noteDir: ctx.noteDir,
    baseName: ctx.baseName,
    customFolder: ctx.customFolder,
    attachmentPath: ctx.attachmentPath,
  });
  // Only "share" yields null; the guard keeps TypeScript happy and is defensive.
  if (path === null) return { savedPath: null, replaced: false };
  const replaced = await adapter.exists(path);
  const dir = vaultDirname(path);
  // The EPUB is written through the adapter as well, so the adapter store is enough (no vault object follows).
  if (dir) await ensureDir(adapter, dir);
  await adapter.writeBinary(path, bytes.buffer as ArrayBuffer);
  return { savedPath: path, replaced };
}
