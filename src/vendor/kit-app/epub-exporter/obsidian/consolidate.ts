// vendored from obsidian-kit@0.170.0, src/apps/epub-exporter/obsidian/consolidate.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, TFile, TFolder, normalizePath } from "obsidian";
import { ensureDir } from "../../../kit/ensure-dir";
import { errorMessage } from "../../../kit/error-message";
import { vaultDirStore } from "../../../kit-obsidian/vault-folder";
import { createExclusive } from "../../../kit-obsidian/path-reservation";
import {
  buildConsolidatePlan, consolidatedBookBody, proseLinkTargets,
  ConsolidatePlan, ChapterMode, ConsolidateInput, AssetMode, ResolvedImageRef, ProseLink,
} from "../core/consolidate-plan";
import { extractImageRefs, rewriteImageRefs } from "../core/image-refs";
import { parseEmbedSpine } from "../core/spine-parser";
import { parseBookMetadata, isBookNote, setCoverPath, stripFrontmatter, chapterTitleOf } from "../core/frontmatter";
import { resolveLinkTarget } from "../../../kit-obsidian/resolve-link";
import { detectEol } from "../../../kit/text-window";

export interface ConsolidatePort {
  createFolder(path: string): Promise<void>;
  /** Read-modify-write in one step (`vault.process`): `fn` gets the text as it is at the moment of writing and must be pure. */
  process(path: string, fn: (content: string) => string): Promise<void>;
  copyFile(sourcePath: string, targetPath: string): Promise<void>;
  moveFile(sourcePath: string, targetPath: string): Promise<void>;
  writeFile(path: string, content: string): Promise<void>;
  copyBinary(sourcePath: string, targetPath: string): Promise<void>;
}

export interface ConsolidateContext {
  mode: ChapterMode;
  bookNoteSourcePath: string;
  bookNoteFrontmatter: string;
}

export interface ConsolidateResult {
  folderPath: string;
  chapterCount: number;
  assetCount: number;
  errors: string[];
}

export async function executeConsolidatePlan(
  port: ConsolidatePort,
  plan: ConsolidatePlan,
  ctx: ConsolidateContext
): Promise<ConsolidateResult> {
  const errors: string[] = [];
  const folder = plan.folderName;
  const run = async (label: string, fn: () => Promise<void>): Promise<void> => {
    try { await fn(); } catch (e) { errors.push(`${label}: ${errorMessage(e)}`); }
  };

  await run("create folder", () => port.createFolder(folder));
  if (plan.assets.length) await run("create _assets", () => port.createFolder(`${folder}/_assets`));

  let chapterCount = 0;
  // The chapters whose file did not arrive: the book note must not name them by the new name.
  const failed = new Set<string>();
  for (const ch of plan.chapters) {
    const target = `${folder}/${ch.targetName}`;
    await run(`chapter ${ch.targetName}`, async () => {
      try {
        if (ctx.mode === "move") await port.moveFile(ch.sourcePath, target);
        else await port.copyFile(ch.sourcePath, target);
      } catch (e) {
        failed.add(ch.sourcePath);
        throw e;
      }
      if (ch.rewrites.length) {
        await port.process(target, (body) => rewriteImageRefs(body, ch.rewrites));
      }
      chapterCount++;
    });
  }

  let assetCount = 0;
  for (const a of plan.assets) {
    await run(`asset ${a.targetName}`, async () => {
      await port.copyBinary(a.sourcePath, `${folder}/${a.targetName}`);
      assetCount++;
    });
  }

  await run("folder note", async () => {
    const target = `${folder}/${plan.bookNoteName}`;
    const render = (rawHead: string, now?: string): string => {
      const fm = setCoverPath(rawHead, plan.coverTarget);
      // The planner builds the body with LF. A CRLF book note keeps CRLF: the seam and the body follow the head (an LF note is left as it is).
      const eol = detectEol(fm);
      const planned = plan.rewrite
        ? consolidatedBookBody(plan.rewrite, { mode: ctx.mode, failed, ...(now === undefined ? {} : { now }) })
        : plan.bookNoteBody;
      const body = eol === "\r\n" ? planned.replace(/\r?\n/g, eol) : planned;
      return fm ? `${fm}${eol}${body}` : body;
    };
    if (ctx.mode === "move") {
      await port.moveFile(ctx.bookNoteSourcePath, target);
      // The renames made Obsidian update links in this note (frontmatter, Markdown links): build on what is there at the moment of
      // writing, not on the text read before the move.
      await port.process(target, (raw) => {
        // `vault.process` gives the BOM along (`vault.read` does not); with it no frontmatter block would be seen.
        const current = raw.replace(/^\uFEFF/, "");
        const now = stripFrontmatter(current);
        return render(current.slice(0, current.length - now.length).trimEnd(), now);
      });
    } else {
      await port.writeFile(target, render(ctx.bookNoteFrontmatter));
    }
  });

  return { folderPath: folder, chapterCount, assetCount, errors };
}

export function createConsolidatePort(app: App): ConsolidatePort {
  const a = app.vault.adapter;
  return {
    async createFolder(path) {
      await ensureDir(vaultDirStore(app), normalizePath(path));
    },
    async process(path, fn) {
      const f = app.vault.getFileByPath(path);
      if (!f) throw new Error(`${path} is gone`);
      await app.vault.process(f, fn);
    },
    async copyFile(sourcePath, targetPath) {
      const f = app.vault.getFileByPath(sourcePath);
      if (!f) throw new Error(`${sourcePath} is gone`);
      await app.vault.copy(f, targetPath);
    },
    async moveFile(sourcePath, targetPath) {
      const f = app.vault.getFileByPath(sourcePath);
      if (!f) throw new Error(`${sourcePath} is gone`);
      await app.fileManager.renameFile(f, targetPath);
    },
    // Creates, never overwrites: the only caller writes a new note into the folder it just made.
    async writeFile(path, content) {
      if (!(await createExclusive(app, path, content))) throw new Error(`${path} already exists`);
    },
    async copyBinary(sourcePath, targetPath) {
      const f = app.vault.getFileByPath(sourcePath);
      if (!f) throw new Error(`${sourcePath} is gone`);
      const bytes = await app.vault.readBinary(f);
      await a.writeBinary(normalizePath(targetPath), bytes);
    },
  };
}

export interface GatheredConsolidate {
  input: ConsolidateInput;
  parentDir: string;         // dir the folder is created in ("" = vault root)
  frontmatterBlock: string;
  bookNoteSourcePath: string;
}

// One spine entry, resolved against the vault: either a present chapter note
// (with its TFile kept alongside for the image-ref pass below) or a dangling
// link that `buildConsolidatePlan` will report as skipped.
interface ResolvedChapter {
  sourcePath: string | null;
  title: string;
  imageRefs: ResolvedImageRef[];
  dest: TFile | null;
}

// Read a book note and resolve everything the pure planner needs. Obsidian-only edge.
export async function gatherConsolidateInput(
  app: App,
  bookFile: TFile,
  assetMode: AssetMode,
  defaultLanguage: string
): Promise<GatheredConsolidate> {
  const content = await app.vault.read(bookFile);
  const fm = (app.metadataCache.getFileCache(bookFile)?.frontmatter ?? {}) as Record<string, unknown>;
  if (!isBookNote(fm)) {
    throw new Error(`${bookFile.path} is not a book note (missing "epub: true" frontmatter)`);
  }
  const body = stripFrontmatter(content);
  const frontmatterBlock = content.slice(0, content.length - body.length).trimEnd();

  const spine = parseEmbedSpine(body);
  const chapters: ResolvedChapter[] = spine.map((entry) => {
    const hit = resolveLinkTarget(app, entry.target, bookFile.path, { extensions: ["md"] });
    const dest = hit.ok ? hit.file : null;
    if (!dest) {
      return { sourcePath: null, title: entry.target, imageRefs: [], dest: null };
    }
    const dfm = (app.metadataCache.getFileCache(dest)?.frontmatter ?? {}) as Record<string, unknown>;
    const title = chapterTitleOf(dfm) ?? dest.basename;
    return { sourcePath: dest.path, title, imageRefs: [], dest };
  });

  // For full mode, read each present chapter body and resolve image refs.
  if (assetMode === "full") {
    for (const c of chapters) {
      if (!c.sourcePath || !c.dest) continue;
      const cbody = stripFrontmatter(await app.vault.read(c.dest));
      c.imageRefs = extractImageRefs(cbody).map((raw) => {
        const hit = resolveLinkTarget(app, raw, c.sourcePath as string, { exactPath: true });
        return { raw, resolvedPath: hit.ok ? hit.file.path : null };
      });
    }
  }

  // Cover: resolve the frontmatter cover value to a vault path.
  let coverPath: string | null = null;
  if (assetMode !== "none") {
    const meta = parseBookMetadata(fm, { fallbackTitle: bookFile.basename, defaultLanguage });
    if (meta.coverImagePath) {
      const hit = resolveLinkTarget(app, meta.coverImagePath, bookFile.path, { exactPath: true });
      coverPath = hit.ok ? hit.file.path : null;
    }
  }

  const parent = bookFile.parent && bookFile.parent.path !== "/" ? bookFile.parent.path : "";
  const siblings = bookFile.parent instanceof TFolder
    ? bookFile.parent.children
        .filter((c): c is TFolder => c instanceof TFolder)
        .map((c) => c.name)
    : [];

  const bookTitle = parseBookMetadata(fm, { fallbackTitle: bookFile.basename, defaultLanguage }).title;

  const chapterPaths = new Set(chapters.map((c) => c.sourcePath));
  const proseLinks: ProseLink[] = [];
  for (const target of proseLinkTargets(body)) {
    const hit = resolveLinkTarget(app, target, bookFile.path, { extensions: ["md"] });
    if (hit.ok && chapterPaths.has(hit.file.path)) proseLinks.push({ target, sourcePath: hit.file.path });
  }

  const input: ConsolidateInput = {
    bookTitle,
    chapters: chapters.map((c) => ({ sourcePath: c.sourcePath, title: c.title, imageRefs: c.imageRefs })),
    bookBody: body,
    coverPath,
    assetMode,
    existingFolderNames: siblings,
    parentDir: parent,
    takenNoteNames: app.vault.getMarkdownFiles().map((f) => f.basename),
    proseLinks,
  };
  return { input, parentDir: parent, frontmatterBlock, bookNoteSourcePath: bookFile.path };
}

/** Prefixes every port path with the parent dir, so the pure planner's `folderName` stays parent-free. Source paths
 *  (copy/move source, `copyBinary` source) are already vault paths and are NOT prefixed. */
function rootedPort(base: ConsolidatePort, parentDir: string): ConsolidatePort {
  const at = (p: string) => (parentDir ? `${parentDir}/${p}` : p);
  return {
    createFolder: (p) => base.createFolder(at(p)),
    process: (p, fn) => base.process(at(p), fn),
    copyFile: (s, t) => base.copyFile(s, at(t)),
    moveFile: (s, t) => base.moveFile(s, at(t)),
    writeFile: (p, c) => base.writeFile(at(p), c),
    copyBinary: (s, t) => base.copyBinary(s, at(t)),
  };
}

export interface PreparedConsolidate {
  plan: ConsolidatePlan;
  /** Vault path of the folder that will be made. */
  folderPath: string;
  gathered: GatheredConsolidate;
}

/** What consolidating `file` would do: reads, writes nothing. */
export async function prepareConsolidate(app: App, file: TFile, assetMode: AssetMode, defaultLanguage: string): Promise<PreparedConsolidate> {
  const gathered = await gatherConsolidateInput(app, file, assetMode, defaultLanguage);
  const plan = buildConsolidatePlan(gathered.input);
  const folderPath = gathered.parentDir ? `${gathered.parentDir}/${plan.folderName}` : plan.folderName;
  return { plan, folderPath, gathered };
}

/** Does what `prepareConsolidate` found. Problems of single files come back in `errors`; nothing here shows a notice. */
export async function runPreparedConsolidate(app: App, prepared: PreparedConsolidate, mode: ChapterMode): Promise<ConsolidateResult> {
  const { plan, gathered, folderPath } = prepared;
  const res = await executeConsolidatePlan(rootedPort(createConsolidatePort(app), gathered.parentDir), plan, {
    mode, bookNoteSourcePath: gathered.bookNoteSourcePath, bookNoteFrontmatter: gathered.frontmatterBlock,
  });
  return { ...res, folderPath };
}
