// vendored from obsidian-kit@0.149.0, src/apps/epub-exporter/obsidian/export.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The export as a function with a result: the surface (main.ts) says its notices from the result, the CLI (cli.ts) builds its
// answer from it. Nothing here shows a notice. (The share destination hands over through the kit, which asks and reports itself.)
import { normalizePath, type App } from "obsidian";
import { assembleBook, planBook, type AssemblerDeps, type BookPlan, type BookSource, type ChapterRenderFinding } from "./book-assembler";
import { createAssemblerDeps } from "./deps";
import { outputTarget, writeEpub } from "./output";
import type { EpubExporterSettings } from "./settings";
import { buildEpub } from "../core/epub-builder";
import { parseBookMetadata } from "../core/frontmatter";
import { resolveOutputPath, sanitizeBase } from "../core/output-path";
import { peekAttachmentPath } from "../../../kit-obsidian/attachment-path";
import { vaultDirname } from "../../../kit/vault-path";
import type { ExportThemeProblem } from "../../../kit-obsidian/theme-export";
import { themedBookCss } from "../core/book-theme";
import { BOOK_THEME_KEY, readBookTheme } from "./theme";
import type { OutputTarget } from "../../../kit-obsidian/output-destination-setting";

export interface ExportPorts {
  deps: AssemblerDeps;
  /** The kit renderer does not draw in a hidden window; the chapters would be empty. */
  windowHidden(): boolean;
}

export function createExportPorts(app: App): ExportPorts {
  return { deps: createAssemblerDeps(app), windowHidden: () => activeDocument.visibilityState === "hidden" };
}

export interface ExportPlan {
  source: BookSource;
  book: BookPlan;
  /** The book title; it names the file. */
  title: string;
}

/** What an export of `source` would write: reads notes only. */
export async function planExport(ports: ExportPorts, source: BookSource): Promise<ExportPlan> {
  const book = await planBook(ports.deps, source);
  const { title } = parseBookMetadata(book.frontmatter, { fallbackTitle: book.fallbackTitle, defaultLanguage: "" });
  return { source, book, title };
}

/** Why an export would write nothing right now. */
export type ExportStop = "no-chapters" | "window-hidden";

export function exportStop(ports: ExportPorts, plan: ExportPlan): ExportStop | null {
  if (plan.book.chapters.length === 0) return "no-chapters";
  return ports.windowHidden() ? "window-hidden" : null;
}

export type ExportResult =
  | { ok: false; reason: ExportStop }
  | {
      ok: true;
      /** `null`: handed over through the system (share destination). */
      savedPath: string | null;
      /** A file of that name was there and got new content. */
      replaced: boolean;
      chapterCount: number;
      missing: string[];
      simplifiedCount: number;
      simplifiedKinds: Record<string, number>;
      renderFindings: ChapterRenderFinding[];
      /** The name of a theme other than the built-in book look; `null` without one. And what could not be taken from it. */
      theme: string | null;
      themeProblems: ExportThemeProblem[];
    };

/** The folder the book counts as lying in, for "beside the note". */
function noteDirOf(app: App, source: BookSource): string {
  if (source.kind === "folder") return vaultDirname(source.path);
  const parent = app.vault.getFileByPath(source.path)?.parent;
  const dir = parent ? parent.path : "";
  return dir === "/" ? "" : dir;
}

const attachmentName = (title: string): string => `${sanitizeBase(title)}.epub`;

/** The attachment path of the real run. Obsidian creates a missing attachment folder on the way. */
async function attachmentPathFor(app: App, source: BookSource, title: string): Promise<string> {
  return normalizePath(await app.fileManager.getAvailablePathForAttachment(attachmentName(title), source.path));
}

/** The folder, name and settings values the output path is built from. `attachmentPath` stays empty for the other destinations. */
function outputContext(app: App, target: OutputTarget, source: BookSource, title: string, attachmentPath: string) {
  return { baseName: title, noteDir: noteDirOf(app, source), customFolder: target.folder, attachmentPath };
}

export type ExportDestination =
  | { ok: true; path: string; replaces: boolean }
  | { ok: false; reason: "share" | "attachment-folder-unknown" };

/** The path the export of `plan` writes to, found without writing anything. */
export async function previewDestination(app: App, settings: EpubExporterSettings, plan: ExportPlan): Promise<ExportDestination> {
  const target = outputTarget(app, settings);
  const dest = target.destination;
  if (dest === "share") return { ok: false, reason: "share" };
  let attachmentPath = "";
  if (dest === "attachmentFolder") {
    // Not `attachmentPathFor`: Obsidian's own call creates a missing attachment folder. Same name and source as the real run.
    const peeked = await peekAttachmentPath(app, attachmentName(plan.title), plan.source.path);
    if (peeked === null) return { ok: false, reason: "attachment-folder-unknown" };
    attachmentPath = peeked;
  }
  const path = resolveOutputPath(dest, outputContext(app, target, plan.source, plan.title, attachmentPath));
  if (path === null) return { ok: false, reason: "share" };
  return { ok: true, path, replaces: await app.vault.adapter.exists(path) };
}

/** What the surface hears while the export runs. A throw from either stops it, and nothing is written. */
export interface ExportHooks {
  beforeChapter?(done: number, total: number, label: string): Promise<void>;
  /** All chapters are drawn, the file comes next. */
  beforeWrite?(): void;
}

/** Draws the chapters of `plan` and writes the book to the destination of the settings. Throws when reading or writing fails. */
export async function runExport(app: App, settings: EpubExporterSettings, ports: ExportPorts, plan: ExportPlan, hooks: ExportHooks = {}): Promise<ExportResult> {
  const stop = exportStop(ports, plan);
  if (stop) return { ok: false, reason: stop };
  const { book, simplifiedCount, simplifiedKinds, missing, renderFindings } = await assembleBook(
    ports.deps, plan.source, { defaultLanguage: settings.defaultLanguage, beforeChapter: hooks.beforeChapter?.bind(hooks) }, plan.book,
  );
  // The window can be hidden while the chapters are drawn: then they are empty, and nothing is written.
  if (renderFindings.some((r) => r.finding.kind === "window-hidden")) return { ok: false, reason: "window-hidden" };
  // Stamp the real modification time (EPUB3 dcterms:modified) — the engine leaves it to the plugin.
  book.metadata.modified = new Date().toISOString().replace(/\.\d+Z$/, "Z");
  const theme = await readBookTheme(app, settings, plan.book.frontmatter);
  book.css = themedBookCss(theme.values, theme.custom);

  hooks.beforeWrite?.();
  const bytes = buildEpub(book);
  const title = book.metadata.title;
  const target = outputTarget(app, settings);
  const attachmentPath = target.destination === "attachmentFolder" ? await attachmentPathFor(app, plan.source, title) : "";
  const { savedPath, replaced } = await writeEpub(app, bytes, target.destination, outputContext(app, target, plan.source, title, attachmentPath));

  return {
    ok: true, savedPath, replaced, chapterCount: book.chapters.length, missing, simplifiedCount, simplifiedKinds, renderFindings,
    theme: theme.key === BOOK_THEME_KEY ? null : theme.label, themeProblems: theme.problems,
  };
}

/** Plan and run in one: what the surface calls. */
export async function exportBook(
  app: App, settings: EpubExporterSettings, source: BookSource, ports: ExportPorts = createExportPorts(app), hooks: ExportHooks = {},
): Promise<ExportResult> {
  return runExport(app, settings, ports, await planExport(ports, source), hooks);
}
