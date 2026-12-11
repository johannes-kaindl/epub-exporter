// vendored from obsidian-kit@0.149.0, src/apps/epub-exporter/core/frontmatter.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { splitFrontmatter, wikilinkOf } from "../../../kit/frontmatter";
import { isFrontmatterKeyName, patchFrontmatter } from "../../../kit/frontmatter-patch";
import { buildFmIndex, getField, normFieldKey, type FmIndex } from "../../../kit/frontmatter-field";
import { coerceStringList, scalarToString } from "../../../kit/string-list";
import { BookMetadata } from "./model";
import { generateUrnUuid } from "./uuid";

// Canonical field -> accepted frontmatter keys (English + German aliases).
const ALIASES: Record<string, string[]> = {
  title: ["title", "titel"],
  author: ["author", "autor", "authors", "autoren"],
  language: ["language", "sprache", "lang"],
  identifier: ["identifier", "isbn"],
  description: ["description", "beschreibung"],
  publisher: ["publisher", "verlag"],
  date: ["date", "datum"],
  series: ["series", "serie", "reihe"],
  seriesIndex: ["series_index", "seriesIndex", "reihe_nr"],
  subject: ["subject", "subjects", "tags", "schlagworte"],
  rights: ["rights", "rechte", "lizenz"],
  cover: ["cover", "titelbild"],
  // What the cover should DEPICT, as opposed to `cover`, which says where the
  // finished image LIVES. Kept in the note rather than in plugin settings: it
  // describes this one book, and the book note is where a book's own facts go.
  coverPrompt: ["cover_prompt", "coverPrompt", "titelbild_prompt"],
};

// A key is found whatever its case, blanks, `_` and `-` (`Titel`, `Series Index`), by the kit's reader.
function pick(fm: FmIndex, canonical: string): unknown {
  return getField(fm, ALIASES[canonical] ?? [canonical]);
}

/** `chapter_title` of a note, trimmed; `null` when it has none. */
export function chapterTitleOf(frontmatter: Record<string, unknown>): string | null {
  const v = getField(buildFmIndex(frontmatter), ["chapter_title"]);
  return typeof v === "string" && v.trim() !== "" ? v.trim() : null;
}

function asString(v: unknown): string | undefined {
  return scalarToString(v);
}

export interface ParseOptions {
  fallbackTitle: string; // note basename, used when no title field is set
  defaultLanguage: string; // used when no language field is set
  rng?: () => number; // injectable for deterministic tests
}

export function isBookNote(fm: Record<string, unknown> | null | undefined): boolean {
  if (!fm) return false;
  const v = fm["epub"] ?? fm["book"];
  return v === true || v === "true";
}

export function parseBookMetadata(
  fm: Record<string, unknown>,
  opts: ParseOptions
): BookMetadata {
  const idx = buildFmIndex(fm);
  const identifier = asString(pick(idx, "identifier")) || generateUrnUuid(opts.rng);
  return {
    title: asString(pick(idx, "title")) || opts.fallbackTitle,
    authors: coerceStringList(pick(idx, "author")),
    language: asString(pick(idx, "language")) || opts.defaultLanguage,
    identifier,
    description: asString(pick(idx, "description")),
    publisher: asString(pick(idx, "publisher")),
    date: asString(pick(idx, "date")),
    series: asString(pick(idx, "series")),
    seriesIndex: asString(pick(idx, "seriesIndex")),
    subjects: coerceStringList(pick(idx, "subject")),
    rights: asString(pick(idx, "rights")),
    coverImagePath: asString(pick(idx, "cover")),
    coverPrompt: asString(pick(idx, "coverPrompt")),
  };
}

// Strip a leading YAML frontmatter block (fence rules of obsidian-kit splitFrontmatter, after Obsidian) so the body handed to a renderer/parser
// has no raw YAML. Shared by deps.ts (render) and sidebar-bridge.ts (spine read).
export function stripFrontmatter(content: string): string {
  return splitFrontmatter(content).body;
}

// Fields scaffolded by the "Insert book frontmatter" command (Plan 2).
// Canonical English keys; the user may rename to German aliases.
export const BOOK_FRONTMATTER_TEMPLATE: Record<string, unknown> = {
  epub: true,
  title: "",
  author: "",
  language: "en",
  cover: "",
  description: "",
  date: "",
  publisher: "",
  identifier: "",
  series: "",
  series_index: "",
  subject: [],
  rights: "",
};

/**
 * Points a book note's cover key at a vault path, as a quoted wikilink. A path with `[ ] # ^ |` cannot be written as a link (`[[…]]` has no escape, the
 * link would point somewhere else): it is stored as plain text then (`wikilinkOf` of the kit returns `null`).
 *
 * Operates on the raw frontmatter text rather than a parsed object on purpose:
 * rewriting the whole block would reorder keys, drop comments and normalise
 * quoting in a note the user hand-writes. Only the one line changes.
 *
 * The German alias is replaced IN PLACE rather than joined by an English key —
 * two cover keys in one note would leave `pick()` to decide which wins, and it
 * answers with whichever the alias list names first, not the newer one.
 *
 * Moved here from `obsidian/consolidate.ts` (2026-08-30), where it was private:
 * it is pure string work on frontmatter, and a second caller now needs it.
 */
export function setCoverPath(frontmatter: string, coverPath: string | null): string {
  if (!coverPath) return frontmatter;
  return setAliased(frontmatter, "cover", wikilinkOf(coverPath) ?? coverPath);
}

/**
 * Stores what the cover should depict, so the next run starts from it.
 *
 * The value is free text from a text area. It is kept on one line (the prompt is
 * shown and stored as one line), so breaks become blanks before the write; the kit quotes
 * whatever else needs it (a colon, a `#`, a leading dash), so the block stays
 * one Obsidian can parse — an unparseable block would silently stop the note
 * being a book note at all.
 */
export function setCoverPrompt(frontmatter: string, prompt: string): string {
  const value = prompt.replace(/\s*[\r\n]+\s*/g, " ").trim();
  if (!value) return frontmatter;
  return setAliased(frontmatter, "coverPrompt", value);
}

/** The key as the block writes it: a line at column 0, as the kit's block reader finds it (same pattern as the kit's `KEY_RE`).
 *  Whether the name found is one the kit writes is the kit's call: `isFrontmatterKeyName`, applied to the trimmed name in `setAliased`. */
const KEY_LINE = /^([A-Za-z0-9_][\w .-]*?):/;

/**
 * Sets one canonical field in the head, under the alias the note already uses.
 *
 * The key is looked up here the way `pick()` reads it (kit `normFieldKey`): with
 * several aliases present the first of `ALIASES` wins, and with several spellings of
 * one alias the last one in the head (the kit's index lets the later key win).
 * A key wrapped in `_` or `-` (`_cover`) is the user's own and is never written.
 * The key found is written as found. With none present the canonical English key
 * is appended. When the kit refuses (block scalar, unclosed fence, key or value it
 * cannot write) the head comes back unchanged.
 */
function setAliased(frontmatter: string, canonical: string, value: string): string {
  const present = new Set<string>();
  for (const line of frontmatter.split(/\r?\n/)) {
    const m = KEY_LINE.exec(line);
    // The reader trims the name (`cover :` is `cover`); a name the kit's writer would refuse is not offered as the key to set.
    const name = (m?.[1] ?? "").trim();
    if (isFrontmatterKeyName(name) && !/^[_-]|[_-]$/.test(name)) present.add(name);
  }
  const names = ALIASES[canonical] ?? [canonical];
  const wanted = names.map((n) => normFieldKey(n));
  let key: string | undefined;
  const lastFirst = [...present].reverse();
  for (const w of wanted) {
    key = lastFirst.find((k) => normFieldKey(k) === w);
    if (key !== undefined) break;
  }
  const r = patchFrontmatter(frontmatter, { set: { [key ?? names[0] ?? canonical]: value }, protect: [] });
  return r.ok ? r.content : frontmatter;
}
