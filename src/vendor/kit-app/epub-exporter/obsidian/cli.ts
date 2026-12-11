// vendored from obsidian-kit@0.149.0, src/apps/epub-exporter/obsidian/cli.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The plugin's actions at the Obsidian CLI (`epub-exporter:<name>`), under the contract of the kit (`cli-actions`).
// Each action translates parameters into the call the surface makes and the result into an answer; the work itself is in
// `export.ts`, `book-frontmatter.ts` and `sidebar-bridge.ts`. The answers are English and do not go through the plugin's i18n.
import type { App } from "obsidian";
import { cliMarkdownFile, cliTargetLabel, cliTargetNote, type CliAction, type CliCall, type CliTarget } from "../../../kit-obsidian/cli-actions";
import { renderNoteFindingMessage } from "../../../kit-obsidian/render-note-strings";
import { EXPORT_THEME_STRINGS_EN, exportThemeProblemText } from "../../../kit-obsidian/theme-export";
import { CliActionError, cliStateText, type CliOutcome } from "../../../kit/cli-contract";
import type { BookSource } from "./book-assembler";
import { previewBookFrontmatter, insertBookFrontmatter, type InsertFrontmatterResult } from "./book-frontmatter";
import {
  createExportPorts, exportStop, planExport, previewDestination, runExport,
  type ExportPlan, type ExportPorts, type ExportStop,
} from "./export";
import { toFolderBookOptions, type EpubExporterSettings, type OutputDestination } from "./settings";
import { outputTarget } from "./output";
import { resolveFolderSource } from "./sidebar-bridge";
import { prepareConsolidate, runPreparedConsolidate, type PreparedConsolidate } from "./consolidate";
import { isBookNote } from "../core/frontmatter";
import type { ChapterMode } from "../core/consolidate-plan";

const DESTINATION_NAMES: Record<OutputDestination, string> = {
  besideNote: "beside-note",
  attachmentFolder: "attachment-folder",
  customFolder: "custom-folder",
  share: "share",
};

/** What `epub-exporter:status` shows: settings and switches, nothing about image generation. */
export function cliState(app: App, s: EpubExporterSettings): Record<string, unknown> {
  const target = outputTarget(app, s);
  return {
    output_destination: DESTINATION_NAMES[target.destination] ?? cliStateText(String(target.destination)),
    output_folder: cliStateText(target.folder),
    default_language: cliStateText(s.defaultLanguage),
    open_sidebar_on_startup: s.openSidebarOnStartup,
    folder_number_prefix: s.folderNumberPrefix,
    folder_page_title: cliStateText(s.folderPageTitle),
    work_dir: cliStateText(s.workDir),
    use_work_copy: s.useWorkCopy,
    consolidate_chapter_mode: cliStateText(s.consolidateChapterMode),
    consolidate_asset_mode: cliStateText(s.consolidateAssetMode),
    theme: cliStateText(s.theme),
    consolidate_target: "a new folder beside the book note, named after the book",
    themes_folder: cliStateText(s.themesFolder),
    custom_css: s.customCss.trim() !== "",
  };
}

/** What an action was pointed at: the source an export would read and how the answer names it. */
interface Pointed {
  source: BookSource;
  label: string;
  /** A folder read from its working copy (the switch is on and the copy exists). */
  fromWorkCopy: boolean;
}

function pointedAt(app: App, settings: EpubExporterSettings, target: CliTarget): Pointed {
  if (target.kind === "file") return { source: { kind: "note", path: cliMarkdownFile(target.file).path }, label: target.file.path, fromWorkCopy: false };
  // Neither action takes the whole vault: the kit refuses `all` and `folder=/` before an action runs; this narrows the type.
  if (target.kind !== "folder") throw new CliActionError("usage", "this action needs one note or one folder", "Give path=, file= or folder=.");
  const { sourcePath } = resolveFolderSource(app, target.folder.path, settings);
  const fromWorkCopy = sourcePath !== target.folder.path;
  return {
    source: { kind: "folder", path: sourcePath, options: toFolderBookOptions(settings) },
    label: `${cliTargetLabel(target)}${fromWorkCopy ? ` (read from its working copy ${sourcePath})` : ""}`,
    fromWorkCopy,
  };
}

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? "" : "s"}`;

function sourceData(pointed: Pointed): Record<string, unknown> {
  return { source_path: pointed.source.path, from_work_copy: pointed.fromWorkCopy };
}

async function listChapters(app: App, settings: EpubExporterSettings, ports: ExportPorts, call: CliCall): Promise<CliOutcome> {
  let target = call.target;
  const active = target === null;
  if (target === null) {
    const file = app.workspace.getActiveFile();
    if (!file || file.extension !== "md") {
      throw new CliActionError("refused", "no note is active", "Name one with path=, file= or folder=.");
    }
    target = { kind: "file", file, by: "path" };
  }
  const pointed = pointedAt(app, settings, target);
  const { book, title } = await planExport(ports, pointed.source);
  const chapters = book.chapters.map((c) => ({ title: c.title, source: c.sourcePath }));
  return {
    summary: `${active ? "The active note " : ""}${pointed.label} would export as "${title}" with ${plural(chapters.length, "chapter")}.`,
    details: [
      ...chapters.map((c, i) => `${i + 1}. ${c.title} (${c.source})`),
      ...book.missing.map((m) => `missing: ${m}`),
    ],
    effect: "none",
    data: { ...sourceData(pointed), active_note: active, kind: book.kind, title, chapters, missing: book.missing },
  };
}

const SHARE_REFUSAL = (): CliActionError => new CliActionError(
  "refused",
  'the output destination is "Share / open in another app", which opens a dialog of the system',
  'Change "Output destination" in the settings of the plugin to a place in the vault.',
);

function stopRefusal(stop: ExportStop, label: string): CliActionError {
  if (stop === "window-hidden") {
    return new CliActionError("refused", "the Obsidian window is hidden, so the chapters would not be drawn", "Bring the window to the front and run it again.");
  }
  return new CliActionError("refused", `${label} has no chapters to export`, "A book note needs an embed that resolves; a folder needs a note.");
}

/** Everything both halves of `export` check before anything else: the destination, the target, whether it can run now. */
async function preparedExport(app: App, settings: EpubExporterSettings, ports: ExportPorts, call: CliCall): Promise<{ pointed: Pointed; plan: ExportPlan }> {
  if (outputTarget(app, settings).destination === "share") throw SHARE_REFUSAL();
  if (call.target === null) throw new CliActionError("usage", "export needs a target", "Give path=, file= or folder=.");
  const pointed = pointedAt(app, settings, call.target);
  const plan = await planExport(ports, pointed.source);
  const stop = exportStop(ports, plan);
  if (stop) throw stopRefusal(stop, pointed.label);
  return { pointed, plan };
}

async function previewExport(app: App, settings: EpubExporterSettings, ports: ExportPorts, call: CliCall): Promise<CliOutcome> {
  const { pointed, plan } = await preparedExport(app, settings, ports, call);
  const destination = await previewDestination(app, settings, plan);
  if (!destination.ok) {
    if (destination.reason === "share") throw SHARE_REFUSAL();
    throw new CliActionError(
      "refused",
      "the path in the attachment folder cannot be told without Obsidian creating it: the attachment setting cannot be read, or the folder is missing and Obsidian would rewrite the file name",
      "Run without dry-run, create the attachment folder first, or choose another output destination.",
    );
  }
  const { path, replaces } = destination;
  const chapters = plan.book.chapters.length;
  return {
    summary: `Would export ${pointed.label} to ${path} (${plural(chapters, "chapter")}${replaces ? ", replacing the file there" : ""}).`,
    details: plan.book.missing.map((m) => `missing: ${m}`),
    effect: replaces ? "changed" : "created",
    paths: [path],
    data: { ...sourceData(pointed), title: plan.title, chapter_count: chapters, missing: plan.book.missing },
  };
}

async function doExport(app: App, settings: EpubExporterSettings, ports: ExportPorts, call: CliCall): Promise<CliOutcome> {
  const { pointed, plan } = await preparedExport(app, settings, ports, call);
  const result = await runExport(app, settings, ports, plan);
  if (!result.ok) throw stopRefusal(result.reason, pointed.label);
  // "share" is refused above; a run that wrote has a path.
  if (result.savedPath === null) throw SHARE_REFUSAL();
  const path = result.savedPath;
  const findings = result.renderFindings.map((r) => ({
    note: r.notePath, kind: r.finding.kind, message: renderNoteFindingMessage(r.finding, { lang: "en" }),
  }));
  const themeProblems = result.themeProblems.map((p) => exportThemeProblemText(EXPORT_THEME_STRINGS_EN, p));
  return {
    summary: `Exported ${pointed.label} to ${path} (${plural(result.chapterCount, "chapter")}${result.replaced ? ", replacing the file there" : ""}).`,
    details: [
      ...result.missing.map((m) => `missing: ${m}`),
      ...(result.theme === null ? [] : [`theme: ${cliStateText(result.theme)}`]),
      ...themeProblems.map((p) => `theme: ${cliStateText(p)}`),
      ...findings.map((f) => `finding in ${f.note}: ${f.message}`),
      ...Object.entries(result.simplifiedKinds).map(([kind, n]) => `simplified: ${kind} ${n}`),
    ],
    effect: result.replaced ? "changed" : "created",
    paths: [path],
    data: {
      ...sourceData(pointed), title: plan.title, chapter_count: result.chapterCount, missing: result.missing,
      simplified: { count: result.simplifiedCount, kinds: result.simplifiedKinds }, findings,
      theme: result.theme === null ? null : cliStateText(result.theme), theme_problems: themeProblems.map(cliStateText),
    },
  };
}

/** The answer for an insert, planned (`preview`) or done. A block that cannot be read is `refused`: nothing was written. */
function frontmatterOutcome(path: string, result: InsertFrontmatterResult, preview: boolean): CliOutcome {
  if (!result.ok) {
    throw new CliActionError("refused", `the frontmatter of ${path} cannot be read (${result.reason}); nothing was written`, "Repair the block in the note first.");
  }
  if (!result.changed) return { summary: `${path} already has every book field.`, effect: "unchanged", data: { note: path } };
  return {
    summary: preview ? `Would add the missing book fields to the frontmatter of ${path}.` : `Added the missing book fields to the frontmatter of ${path}.`,
    effect: "changed",
    paths: [path],
    data: { note: path },
  };
}

async function preparedConsolidate(app: App, settings: EpubExporterSettings, call: CliCall): Promise<{ note: string; prepared: PreparedConsolidate }> {
  const file = cliTargetNote(call);
  if (!isBookNote(app.metadataCache.getFileCache(file)?.frontmatter)) {
    throw new CliActionError("refused", `${file.path} is not a book note`, 'A book note has "epub: true" in its frontmatter.');
  }
  return { note: file.path, prepared: await prepareConsolidate(app, file, settings.consolidateAssetMode, settings.defaultLanguage) };
}

/** How many other notes link to a note a move takes away: Obsidian rewrites those links. Counted before anything moves. */
function linkingNotes(app: App, note: string, { plan }: PreparedConsolidate): number {
  const moved = new Set([note, ...plan.chapters.map((c) => c.sourcePath)]);
  return Object.entries(app.metadataCache.resolvedLinks ?? {})
    .filter(([from, to]) => !moved.has(from) && Object.keys(to).some((path) => moved.has(path))).length;
}

/** The answer of both consolidate actions, planned (`done` false) or done. `linkedFrom` is given for a move only. */
function consolidateOutcome(note: string, { plan, folderPath }: PreparedConsolidate, mode: ChapterMode, done: boolean, linkedFrom: number | null): CliOutcome {
  const chapters = plan.chapters.map((c) => ({ from: c.sourcePath, to: `${folderPath}/${c.targetName}` }));
  const verb = mode === "move" ? (done ? "Moved" : "Would move") : (done ? "Copied" : "Would copy");
  return {
    summary: `${verb} the book ${note} into ${folderPath} (${plural(chapters.length, "chapter")}).`,
    details: [
      ...chapters.map((c) => `${c.from} -> ${c.to}`),
      ...(plan.skipped > 0 ? [`missing: ${plural(plan.skipped, "embed")} without a note, left as written`] : []),
    ],
    effect: mode === "move" ? "changed" : "created",
    paths: [`${folderPath}/${plan.bookNoteName}`, ...chapters.map((c) => c.to), ...plan.assets.map((a) => `${folderPath}/${a.targetName}`)],
    data: { note, folder: folderPath, chapters, missing_count: plan.skipped, ...(linkedFrom === null ? {} : { linked_from: linkedFrom }) },
  };
}

function consolidateAction(settings: () => EpubExporterSettings, mode: ChapterMode): CliAction {
  const preview = async (call: CliCall): Promise<CliOutcome> => {
    const { note, prepared } = await preparedConsolidate(call.app, settings(), call);
    return consolidateOutcome(note, prepared, mode, false, mode === "move" ? linkingNotes(call.app, note, prepared) : null);
  };
  return {
    name: mode === "move" ? "consolidate-move" : "consolidate",
    description: mode === "move"
      ? "Move a book note and its chapter notes into a new folder beside it, the chapters renamed in reading order; images are copied as the settings say. "
        + "The book note is rewritten, and Obsidian updates links to the moved notes as its own setting says (data.linked_from counts the other notes that link to them)."
      : "Copy a book note and its chapter notes into a new folder beside it, the chapters renamed in reading order; images are copied as the settings say. The originals stay.",
    writes: true,
    dryRun: true,
    ...(mode === "move" ? { confirm: "overwrite" as const } : {}),
    scope: ["path", "file"],
    writesTo: { description: "A new folder beside the book note, named after the book.", state: "consolidate_target" },
    preview,
    run: async (call) => {
      const { note, prepared } = await preparedConsolidate(call.app, settings(), call);
      const linkedFrom = mode === "move" ? linkingNotes(call.app, note, prepared) : null;
      const result = await runPreparedConsolidate(call.app, prepared, mode);
      if (result.errors.length > 0) throw new Error(`${plural(result.errors.length, "problem")} in ${result.folderPath}: ${result.errors.join("; ")}`);
      return consolidateOutcome(note, prepared, mode, true, linkedFrom);
    },
  };
}

/** The actions of this plugin. `current` is read once per call; `ports` exists so that a test can draw without a window. */
export function epubCliActions(current: () => EpubExporterSettings, ports: (app: App) => ExportPorts = createExportPorts): CliAction[] {
  // A call works on one reading of the settings: a destination changed while the chapters are drawn does not redirect the run.
  const settings = (): EpubExporterSettings => ({ ...current() });
  return [
    {
      name: "chapters",
      description: "List the chapters an export of a note or folder would have; without a target, of the active note.",
      writes: false,
      scope: ["path", "file", "folder"],
      run: (call) => listChapters(call.app, settings(), ports(call.app), call),
    },
    {
      name: "export",
      description: "Export a note or a folder as an EPUB to the output destination of the settings; a file of the same name is replaced. "
        + "The answer comes when the file is written, which can take longer than a minute for a large book; the CLI was measured to wait up to 300 s (window visible), nothing longer.",
      writes: true,
      dryRun: true,
      scope: ["path", "file", "folder"],
      writesTo: { description: "The output destination of the settings (beside the note or folder, the attachment folder, or the custom folder).", state: "output_destination" },
      preview: (call) => previewExport(call.app, settings(), ports(call.app), call),
      run: (call) => doExport(call.app, settings(), ports(call.app), call),
    },
    {
      name: "insert-frontmatter",
      description: "Add the missing book fields to the frontmatter of a note; existing fields stay as they are.",
      writes: true,
      dryRun: true,
      scope: ["path", "file"],
      preview: async (call) => {
        const file = cliTargetNote(call);
        return frontmatterOutcome(file.path, await previewBookFrontmatter(call.app, file), true);
      },
      run: async (call) => {
        const file = cliTargetNote(call);
        const planned = await previewBookFrontmatter(call.app, file);
        // Nothing to add, or a block that cannot be read: the note is not even opened for writing.
        if (!planned.ok || !planned.changed) return frontmatterOutcome(file.path, planned, false);
        return frontmatterOutcome(file.path, await insertBookFrontmatter(call.app, file), false);
      },
    },
    consolidateAction(settings, "copy"),
    consolidateAction(settings, "move"),
  ];
}
