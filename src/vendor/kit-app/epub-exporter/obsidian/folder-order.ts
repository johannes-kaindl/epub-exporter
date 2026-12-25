// vendored from obsidian-kit@0.171.1, src/apps/epub-exporter/obsidian/folder-order.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The writers of the folder mode: order into the notes' front matter (button and board), and the `.base` file over them.
// Every number is worked out from the text on disk, not from the metadata cache, which lags behind a write.
import { getFrontMatterInfo, parseYaml, type App, type TFile } from "obsidian";
import { patchFrontmatter, type FrontmatterPatchResult } from "../../../kit/frontmatter-patch";
import { createExclusive, reservePath } from "../../../kit-obsidian/path-reservation";
import { editNote } from "../../../kit-obsidian/edit-note";
import { readUtf8 } from "../../../kit-obsidian/read-utf8";
import { noteNotUtf8Text } from "../../../kit-obsidian/write-ports";
import { normFieldKey } from "../../../kit/frontmatter-field";
import { errorMessage } from "../../../kit/error-message";
import { bookBaseText, orderPatches, type BaseNames, type NoteOrderPatch } from "../core/book-order";
import { buildBookTree, fileInputFromNote, type FolderFileInput } from "../core/folder-tree";
import { stripFrontmatter } from "../core/frontmatter";
import { createAssemblerDeps } from "./deps";
import { toFolderBookOptions, type EpubExporterSettings } from "./settings";

export const BASE_FILE_NAME = "EPUB order.base";

export interface OrderResult {
  written: number;
  unchanged: number;
  failed: string[];
  /** A note could not be changed, so none was. */
  refused: boolean;
}

/** The front matter of a text as an object; throws on a block that is not YAML. */
function frontmatterOf(text: string): Record<string, unknown> {
  const info = getFrontMatterInfo(text);
  if (!info.exists) return {};
  const parsed: unknown = parseYaml(info.frontmatter);
  return typeof parsed === "object" && parsed !== null ? (parsed as Record<string, unknown>) : {};
}

/** The notes below `folderPath` as the book tree reads them, from their text on disk. */
export async function readFolderFiles(app: App, folderPath: string): Promise<{ files: FolderFileInput[]; failed: string[] }> {
  const files: FolderFileInput[] = [];
  const failed: string[] = [];
  for (const path of await createAssemblerDeps(app).listFolderNotes(folderPath)) {
    const file = app.vault.getFileByPath(path);
    try {
      if (!file) throw new Error("not a file");
      const text = await app.vault.read(file);
      files.push(fileInputFromNote({ path, frontmatter: frontmatterOf(text), body: stripFrontmatter(text) }));
    } catch (e) {
      console.error("EPUB Exporter: cannot read note", path, errorMessage(e));
      failed.push(path);
    }
  }
  return { files, failed };
}

/** Runs `fn` while no other writer of this folder runs (button and board share the lock); `null`, and nothing run, while one does. */
export async function withFolderLock<T>(app: App, folderPath: string, fn: () => Promise<T>): Promise<T | null> {
  const release = reservePath(app, `epub-exporter:order:${folderPath}`);
  if (release === null) return null;
  try {
    return await fn();
  } finally {
    release();
  }
}

/** The patch on a text. A key the note already spells another way (`Epub-Order`) is written under that spelling, never added twice. */
function patchText(text: string, patch: NoteOrderPatch): FrontmatterPatchResult | { ok: false; reason: string } {
  let keys: string[];
  try {
    keys = Object.keys(frontmatterOf(text));
  } catch (e) {
    return { ok: false, reason: errorMessage(e) };
  }
  const spellings = (name: string): string[] => keys.filter((k) => normFieldKey(k) === normFieldKey(name));
  const set = Object.fromEntries(Object.entries(patch.set).map(([k, v]) => [spellings(k).at(-1) ?? k, v]));
  const ensure = Object.fromEntries(Object.entries(patch.ensure).filter(([k]) => spellings(k).length === 0));
  const remove = (patch.remove ?? []).flatMap(spellings);
  return patchFrontmatter(text, { set, ensure, remove, create: true, protect: [] });
}

/** Writes each patch into its note, line by line. All patches are tried dry first: one refusal and nothing is written. */
export async function applyPatches(app: App, patches: readonly NoteOrderPatch[]): Promise<OrderResult> {
  const ready: Array<{ file: TFile; patch: NoteOrderPatch }> = [];
  const failed: string[] = [];
  const fail = (path: string, reason: string): void => {
    console.error("EPUB Exporter: cannot write the order into", path, reason);
    failed.push(path);
  };
  for (const patch of patches) {
    const file = app.vault.getFileByPath(patch.path);
    if (!file) { fail(patch.path, "not a file"); continue; }
    try {
      const text = await readUtf8(app, file);
      // `editNote` would refuse this note later, when the notes before it have been written.
      if (text === null) { fail(patch.path, noteNotUtf8Text(patch.path)); continue; }
      const tried = patchText(text, patch);
      if (tried.ok) ready.push({ file, patch });
      else fail(patch.path, tried.reason);
    } catch (e) {
      fail(patch.path, errorMessage(e));
    }
  }
  if (failed.length > 0) return { written: 0, unchanged: 0, failed, refused: true };
  let written = 0;
  let unchanged = 0;
  for (const { file, patch } of ready) {
    const done: { result?: ReturnType<typeof patchText> } = {};
    try {
      await editNote(app, file, (text) => {
        done.result = patchText(text, patch);
        return done.result.ok && done.result.changed ? done.result.content : null;
      });
    } catch (e) {
      fail(patch.path, errorMessage(e));
      continue;
    }
    if (!done.result?.ok) fail(patch.path, done.result?.reason ?? "not processed");
    else if (done.result.changed) written++;
    else unchanged++;
  }
  return { written, unchanged, failed, refused: false };
}

/** Writes `epub_order` and `epub_exclude` into the pages of the book of `folderPath`, in the order it has now. `null`: another write
 *  of this folder is running. */
export async function writeBookOrder(app: App, folderPath: string, settings: EpubExporterSettings): Promise<OrderResult | null> {
  return withFolderLock(app, folderPath, async () => {
    const { files, failed } = await readFolderFiles(app, folderPath);
    if (failed.length > 0) return { written: 0, unchanged: 0, failed, refused: true };
    return applyPatches(app, orderPatches(files, buildBookTree(folderPath, files, toFolderBookOptions(settings))));
  });
}

/** Creates the `.base` in the folder; an existing one is left as it is. */
export async function createBookBase(app: App, folderPath: string, names: BaseNames): Promise<{ path: string; created: boolean }> {
  const path = folderPath === "" ? BASE_FILE_NAME : `${folderPath}/${BASE_FILE_NAME}`;
  return { path, created: (await createExclusive(app, path, bookBaseText(names))) !== null };
}
