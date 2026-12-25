// vendored from obsidian-kit@0.171.1, src/apps/epub-exporter/core/consolidate-plan.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { sanitizeBase } from "./output-path";
import { baseName } from "../../../kit/rel-path";
import { foldCase } from "../../../kit/fold-case";
import { matchEmbedLine } from "./spine-parser";
import { listAllFences } from "../../../kit/fences";
import { findInlineCodeSpans } from "../../../kit/code-spans";

// Nicht `splitFileName`: Punkt und Schreibweise der Endung bleiben, sonst hieße `Bild.PNG` nach dem Verschieben `Bild.png`.
function splitExt(name: string): [string, string] {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
}

interface AssetPlanState {
  assets: AssetCopy[];
  bySource: Map<string, string>; // source vault path -> "_assets/<finalName>"
  usedNames: Set<string>;        // final _assets/ names already taken
}

// Register a source path as an _assets/ copy, de-colliding the basename. Idempotent per source.
function registerAsset(state: AssetPlanState, sourcePath: string): string {
  const existing = state.bySource.get(sourcePath);
  if (existing) return existing;
  const [stem, ext] = splitExt(baseName(sourcePath));
  let name = `${stem}${ext}`;
  for (let n = 2; state.usedNames.has(name); n++) name = `${stem} (${n})${ext}`;
  state.usedNames.add(name);
  const target = `_assets/${name}`;
  state.assets.push({ sourcePath, targetName: target });
  state.bySource.set(sourcePath, target);
  return target;
}

export type ChapterMode = "copy" | "move";
export type AssetMode = "full" | "cover" | "none";

export interface ResolvedImageRef {
  raw: string;
  resolvedPath: string | null;
}
export interface ConsolidateChapterInput {
  sourcePath: string | null;
  title: string;
  imageRefs: ResolvedImageRef[];
}
export interface ConsolidateInput {
  bookTitle: string;
  chapters: ConsolidateChapterInput[];
  /** The body of the book note. `chapters` has one entry per chapter line in it (`matchEmbedLine`), in order. */
  bookBody: string;
  coverPath: string | null;
  assetMode: AssetMode;
  existingFolderNames: string[];
  /** The folder the new book folder goes into ("" = vault root). */
  parentDir?: string;
  /** Basenames (without `.md`) of the notes the vault holds. A chapter file of the same name is linked by its full path. */
  takenNoteNames?: string[];
  /** Wikilinks in the book note outside the chapter lines that point at a chapter: the path as written, and the note it means. */
  proseLinks?: ProseLink[];
}
export interface ProseLink {
  target: string;
  sourcePath: string;
}
/** What the book body is built from once it is known which chapters arrived. */
export interface BookRewrite {
  body: string;
  /** One entry per chapter line of the body, in order; `null` for a line without a note. */
  lineSources: Array<string | null>;
  /** Source path of a chapter to the link text of its new file. */
  linkNames: Record<string, string>;
  proseLinks: ProseLink[];
}
export interface AssetCopy {
  sourcePath: string;
  targetName: string;
}
export interface PlannedChapterOp {
  sourcePath: string;
  targetName: string;
  rewrites: Array<{ from: string; to: string }>;
}
export interface ConsolidatePlan {
  folderName: string;
  bookNoteName: string;
  bookNoteBody: string;
  chapters: PlannedChapterOp[];
  assets: AssetCopy[];
  /** Vault path of the copied cover asset, or null. Bare path, not a wikilink:
   *  the link syntax belongs to whoever writes it into a note. */
  coverTarget: string | null;
  skipped: number;
  /** `bookNoteBody` is the body for a copy in which every chapter arrived; the executor builds the real one from this. */
  rewrite?: BookRewrite;
}

// Compared case-folded: on a case-insensitive disk (macOS, Windows) "garden" and "Garden" are one folder, and the copied
// `_assets` would overwrite the files already in it.
function uniqueName(base: string, existing: string[]): string {
  const taken = new Set(existing.map((name) => foldCase(name)));
  if (!taken.has(foldCase(base))) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})`;
    if (!taken.has(foldCase(candidate))) return candidate;
  }
}

/** The path inside `![[…]]`, up to a section, block or alias. */
const EMBED_PATH = /!\[\[[^\]#|^]*/;
/** The path of any wikilink or embed; each match ends before the next `[`, so the search stays linear. */
const LINK_PATH = /\[\[([^[\]\n#|^]+)/g;

const withoutMd = (path: string): string => path.replace(/\.md$/i, "");

/** The paths of the wikilinks outside the chapter lines and outside code, each with where it stands. */
function proseMatches(body: string): Array<{ line: number; at: number; length: number; target: string }> {
  const inFence = new Set<number>();
  for (const f of listAllFences(body)) for (let i = f.openLine; i <= f.closeLine; i++) inFence.add(i);
  const out: Array<{ line: number; at: number; length: number; target: string }> = [];
  body.split(/\r?\n/).forEach((line, i) => {
    if (inFence.has(i) || matchEmbedLine(line) !== null) return;
    const code = findInlineCodeSpans(line);
    for (const m of line.matchAll(LINK_PATH)) {
      if (code.some((c) => m.index >= c.start && m.index < c.end)) continue;
      out.push({ line: i, at: m.index + 2, length: (m[1] ?? "").length, target: m[1] ?? "" });
    }
  });
  return out;
}

/** The link paths a book note names outside its chapter lines (code left out), once each. */
export function proseLinkTargets(body: string): string[] {
  return [...new Set(proseMatches(body).map((m) => m.target))];
}

/** The book note with each chapter line pointed at the chapter's new file. Dead embeds, section and alias suffixes and the text
 *  between the lines stay where they are. A chapter in `failed` did not arrive: its line names the old note by its full path,
 *  which still holds.
 *
 *  `now` is the body as it stands after a move (default: the body the plan was made from). Obsidian may have pointed links in it
 *  at the new names already; those stay as Obsidian wrote them. The other wikilinks to a chapter in the running text follow their
 *  chapter here. Markdown links `[…](…)` are left to Obsidian. */
export function consolidatedBookBody(
  rewrite: BookRewrite,
  opts: { mode: ChapterMode; failed: ReadonlySet<string>; now?: string },
): string {
  const now = opts.now ?? rewrite.body;
  const lines = now.split(/\r?\n/);
  if (opts.mode === "move") {
    const bySpelling = new Map(rewrite.proseLinks.map((l) => [l.target, l.sourcePath]));
    const before = proseMatches(rewrite.body);
    const found = proseMatches(now);
    // From the back, so that the positions found earlier in the same line stay true.
    for (const [i, m] of [...found.entries()].reverse()) {
      // Rewritten by Obsidian: its new spelling may read like another chapter's old one.
      if (before.length === found.length && before[i]?.target !== m.target) continue;
      const source = bySpelling.get(m.target);
      const name = source === undefined || opts.failed.has(source) ? undefined : rewrite.linkNames[source];
      const line = lines[m.line];
      if (name !== undefined && line !== undefined) lines[m.line] = line.slice(0, m.at) + name + line.slice(m.at + m.length);
    }
  }
  const targets = (text: string): string[] => text.split(/\r?\n/).flatMap((l) => matchEmbedLine(l) ?? []);
  const old = targets(rewrite.body);
  const current = targets(now);
  const newName = (i: number): string => baseName(rewrite.linkNames[rewrite.lineSources[i] ?? ""] ?? "");
  // The place of a line tells its chapter only while each line still names the chapter it named before, or that chapter's new file. Once a
  // line was added, removed or moved, the old spelling tells it; a line spelled any other way is new, or Obsidian has renamed it already.
  const inPlace = old.length === current.length && current.every((target, i) => target === old[i] || withoutMd(baseName(target)) === newName(i));
  const byTarget = new Map(old.map((target, i) => [target, rewrite.lineSources[i]]));
  let chapter = 0;
  const out = lines.map((line) => {
    const named = matchEmbedLine(line);
    if (named === null) return line;
    const source = inPlace ? rewrite.lineSources[chapter++] : byTarget.get(named);
    if (!source) return line;
    const target = opts.failed.has(source) ? withoutMd(source) : rewrite.linkNames[source];
    return target === undefined ? line : line.replace(EMBED_PATH, () => `![[${target}`);
  });
  return out.join("\n").replace(/^(?:[ \t]*\n)+/, "").trimEnd();
}

export function buildConsolidatePlan(input: ConsolidateInput): ConsolidatePlan {
  const folderName = uniqueName(sanitizeBase(input.bookTitle), input.existingFolderNames);

  const found = input.chapters.filter(
    (c): c is ConsolidateChapterInput & { sourcePath: string } => c.sourcePath !== null
  );
  const skipped = input.chapters.length - found.length;
  // A note embedded twice (two of its sections) is one file: a second move would find nothing left to move.
  const present = [...new Map(found.map((c) => [c.sourcePath, c])).values()];
  const width = Math.max(2, String(present.length).length);

  const chapters: PlannedChapterOp[] = present.map((c, i) => {
    const num = String(i + 1).padStart(width, "0");
    return {
      sourcePath: c.sourcePath,
      targetName: `${num} - ${sanitizeBase(c.title)}.md`,
      rewrites: [],
    };
  });

  // A bare link is enough while no other note carries the name (two books with a "01 - Preface" would otherwise share it).
  const taken = new Set((input.takenNoteNames ?? []).map((name) => foldCase(name)));
  const folderPath = input.parentDir ? `${input.parentDir}/${folderName}` : folderName;
  const rewrite: BookRewrite = {
    body: input.bookBody,
    lineSources: input.chapters.map((c) => c.sourcePath),
    linkNames: Object.fromEntries(chapters.map((c) => {
      const name = withoutMd(c.targetName);
      return [c.sourcePath, taken.has(foldCase(name)) ? `${folderPath}/${name}` : name];
    })),
    proseLinks: input.proseLinks ?? [],
  };
  const bookNoteBody = consolidatedBookBody(rewrite, { mode: "copy", failed: new Set() });
  // The book note is written after the chapters: a title like "01 - Foo" must not take the file of chapter "Foo".
  const bookNoteName = `${uniqueName(folderName, chapters.map((c) => withoutMd(c.targetName)))}.md`;

  const assetState: AssetPlanState = { assets: [], bySource: new Map(), usedNames: new Set() };
  let coverTarget: string | null = null;

  if (input.assetMode !== "none" && input.coverPath) {
    const target = registerAsset(assetState, input.coverPath);
    coverTarget = target;
  }

  if (input.assetMode === "full") {
    present.forEach((c, i) => {
      for (const ref of c.imageRefs) {
        if (!ref.resolvedPath) continue;
        const target = registerAsset(assetState, ref.resolvedPath);
        const planned = chapters[i];
        if (!planned) throw new Error("consolidate plan out of step with its chapters");
        planned.rewrites.push({ from: ref.raw, to: target });
      }
    });
  }

  return {
    folderName,
    bookNoteName,
    bookNoteBody,
    chapters,
    assets: assetState.assets,
    coverTarget,
    skipped,
    rewrite,
  };
}
