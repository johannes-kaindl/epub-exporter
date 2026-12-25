// vendored from obsidian-kit@0.171.1, src/apps/epub-exporter/obsidian/book-frontmatter.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App, TFile } from "obsidian";
import { BOOK_FRONTMATTER_TEMPLATE } from "../core/frontmatter";
import { editNote } from "../../../kit-obsidian/edit-note";
import type { FmValue } from "../../../kit/frontmatter";
import { patchFrontmatter, type FmLiteral, type FrontmatterPatchResult } from "../../../kit/frontmatter-patch";

export type InsertFrontmatterResult =
  | { ok: true; changed: boolean }
  | { ok: false; reason: Extract<FrontmatterPatchResult, { ok: false }>["reason"] };

/**
 * The template as the kit's patch wants it. The kit's value type has no boolean: `epub: true` goes in as a literal so it stays a YAML
 * boolean in the note (a string would be quoted, and `isBookNote` would still accept it, but the properties editor would show text).
 */
function templateFields(): Record<string, FmValue | FmLiteral> {
  const out: Record<string, FmValue | FmLiteral> = {};
  for (const [key, value] of Object.entries(BOOK_FRONTMATTER_TEMPLATE)) {
    if (typeof value === "boolean") out[key] = { literal: String(value) };
    else out[key] = Array.isArray(value) ? [...(value as string[])] : (value as FmValue);
  }
  return out;
}

/** What adding the book template to this text gives: each field only if absent. Pure; the insert and its preview share it. */
function patchBookFrontmatter(text: string): FrontmatterPatchResult {
  return patchFrontmatter(text, { ensure: templateFields(), create: true, protect: [] });
}

const outcomeOf = (patched: FrontmatterPatchResult): InsertFrontmatterResult =>
  patched.ok ? { ok: true, changed: patched.changed } : { ok: false, reason: patched.reason };

/** What `insertBookFrontmatter` would do to the note as it is now; reads only. */
export async function previewBookFrontmatter(app: App, file: TFile): Promise<InsertFrontmatterResult> {
  return outcomeOf(patchBookFrontmatter(await app.vault.read(file)));
}

/**
 * Adds the book template to a note: each field only if absent, never an overwrite.
 *
 * Works on the note's text and not through `processFrontMatter`, which re-serialises the whole block: it turns `foo: [a, b]` into a block
 * list and drops comments (measured 2026-10-25 on plugin 0.7.0). Here the note's own lines stay byte for byte, and the line ending of the
 * note is kept. A block the kit cannot read (a fence that never closes) is left as it is and reported, never rewritten.
 * An open note is changed in its editor (`editNote`); when the change does not reach the disk, this throws and names the note.
 */
export async function insertBookFrontmatter(app: App, file: TFile): Promise<InsertFrontmatterResult> {
  let result: InsertFrontmatterResult = { ok: true, changed: false };
  await editNote(app, file, (text) => {
    const patched = patchBookFrontmatter(text);
    result = outcomeOf(patched);
    return patched.ok && patched.changed ? patched.content : null;
  });
  return result;
}
