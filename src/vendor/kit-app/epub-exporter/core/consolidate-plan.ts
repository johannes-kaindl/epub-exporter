// vendored from obsidian-kit@0.142.0, src/apps/epub-exporter/core/consolidate-plan.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { sanitizeBase } from "./output-path";
import { baseName } from "../../../kit/rel-path";
import { foldCase } from "../../../kit/fold-case";
import { matchEmbedLine } from "./spine-parser";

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
}

// Compared case-folded: on a case-insensitive disk (macOS, Windows) "garden" and "Garden" are one folder, and the copied
// `_assets` would overwrite the files already in it.
function uniqueFolderName(base: string, existing: string[]): string {
  const taken = new Set(existing.map((name) => foldCase(name)));
  if (!taken.has(foldCase(base))) return base;
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})`;
    if (!taken.has(foldCase(candidate))) return candidate;
  }
}

/** The path inside `![[…]]`, up to a section, block or alias. */
const EMBED_PATH = /!\[\[[^\]#|^]*/;

/** The book note as it was, with the path of each chapter line pointed at the chapter's new file. Dead embeds, section and
 *  alias suffixes and the text between the lines stay where they are. */
function rewriteBookBody(body: string, targets: ReadonlyArray<string | null>): string {
  let chapter = 0;
  const lines = body.split(/\r?\n/).map((line) => {
    if (matchEmbedLine(line) === null) return line;
    const target = targets[chapter++];
    return target ? line.replace(EMBED_PATH, () => `![[${target.replace(/\.md$/i, "")}`) : line;
  });
  return lines.join("\n").replace(/^(?:[ \t]*\n)+/, "").trimEnd();
}

export function buildConsolidatePlan(input: ConsolidateInput): ConsolidatePlan {
  const folderName = uniqueFolderName(sanitizeBase(input.bookTitle), input.existingFolderNames);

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

  const targetBySource = new Map(chapters.map((c) => [c.sourcePath, c.targetName]));
  const bookNoteBody = rewriteBookBody(
    input.bookBody,
    input.chapters.map((c) => (c.sourcePath === null ? null : targetBySource.get(c.sourcePath) ?? null))
  );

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
    bookNoteName: `${folderName}.md`,
    bookNoteBody,
    chapters,
    assets: assetState.assets,
    coverTarget,
    skipped,
  };
}
