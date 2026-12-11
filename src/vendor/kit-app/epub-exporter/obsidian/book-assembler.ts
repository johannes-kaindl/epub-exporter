// vendored from obsidian-kit@0.149.0, src/apps/epub-exporter/obsidian/book-assembler.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Book, Chapter, ImageAsset, TocEntry } from "../core/model";
import { parseBookMetadata, isBookNote, chapterTitleOf } from "../core/frontmatter";
import { parseEmbedSpine } from "../core/spine-parser";
import { buildBookTree, fileInputFromNote, flattenPages, type BookNode, type BookTree, type FolderBookOptions } from "../core/folder-tree";
import { createLinkResolver } from "../../../kit/link-resolver";
import { domToXhtml, RenderContext } from "../core/dom-to-xhtml";
import { createMediaRegistry, mediaTypeForName, sniffMediaType } from "../../../kit/media-registry";
import { parseLinkTarget } from "../../../kit/link-target";
import { DEFAULT_BOOK_CSS } from "../core/epub-builder";
import { restoreCodeBlocks, ExtractedCode } from "../core/code-blocks";
import type { RenderNoteFinding } from "../../../kit-obsidian/render-note";

export interface NoteData {
  path: string;
  basename: string;
  frontmatter: Record<string, unknown>;
  body: string; // markdown, frontmatter already stripped
}

export interface RenderedNote {
  /** Lives only inside the `use` callback of `renderMarkdown` (the kit's `withRenderedNote` removes the host afterwards). */
  root: HTMLElement;
  codes: ExtractedCode[]; // fenced code pulled out before render, re-injected after dom-to-xhtml
  /** Findings of the kit renderer (timeout, mermaid missing, metadata not ready …); empty in fakes. */
  findings: RenderNoteFinding[];
  /** Kinds of elements that were lost before the conversion (a canvas that could not become a picture); they count as simplified. */
  dropped?: string[];
}

export interface ImageSource {
  data: Uint8Array;
  /** Vault path; its extension names the media type when the bytes do not. */
  path: string;
  /** The type a `data:` URL declares. */
  mediaType?: string;
}

/** A render finding with the chapter note it came from. */
export interface ChapterRenderFinding { notePath: string; finding: RenderNoteFinding }

// Injected Obsidian port bundle — real impl (app.*) is built in Plan 3.
export interface AssemblerDeps {
  /** Renders `markdown` and hands the drawn tree to `use`; the tree is gone when `use` returns. */
  renderMarkdown<T>(markdown: string, sourcePath: string, use: (rendered: RenderedNote) => Promise<T>): Promise<T>;
  readNote(path: string): Promise<NoteData | null>;
  resolveNotePath(target: string, sourcePath: string): string | null;
  readImage(target: string, sourcePath: string): Promise<ImageSource | null>;
  listFolderNotes(folderPath: string): Promise<string[]>;
}

export type BookSource =
  | { kind: "note"; path: string }
  | { kind: "folder"; path: string; options: FolderBookOptions };

export interface AssembledBook {
  book: Book;
  simplifiedCount: number;
  /** Die Summe `simplifiedCount` nach Art aufgeschlüsselt: `image`, `math`, `callout` oder der Tag-Name des unbekannten Elements. */
  simplifiedKinds: Record<string, number>;
  missing: string[];
  /** Findings of the renderer per chapter, in chapter order. */
  renderFindings: ChapterRenderFinding[];
}

export interface ChapterPlan {
  title: string;
  body: string; // markdown to render
  sourcePath: string;
  /** The running text of the book note: a file of the EPUB, but not one of the chapter notes the progress counts. */
  bookText?: true;
}

/** What an export will contain, read from the notes without drawing anything. */
export interface BookPlan {
  kind: "book" | "note" | "folder";
  /** The chapters in reading order, one per file of the EPUB. */
  chapters: ChapterPlan[];
  /** Embeds without a target, and folder notes that could not be read. */
  missing: string[];
  /** The metadata block of the book (empty for a folder). */
  frontmatter: Record<string, unknown>;
  /** The title when the block names none. */
  fallbackTitle: string;
  /** The note a cover path of the block is resolved from. */
  metadataSourcePath: string;
  toc?: TocEntry[];
  /** Folder books only: the chapter index a link target points at. */
  resolveFolderLink: ((target: string, fromPath: string) => number | null) | null;
}

/** The nested table of contents of a folder tree. `indexOf` gives the chapter index of a page path.
 *  A chapter's entry points at its intro page, or at its first page when it has none; the intro is not listed again as a child. */
function tocFromTree(tree: BookTree, indexOf: (path: string) => number): TocEntry[] {
  const firstPath = (node: BookNode): string => {
    if (node.kind === "page") return node.path;
    if (node.intro) return node.intro.path;
    const first = node.children[0];
    if (!first) throw new Error(`a chapter without a page: ${node.title}`);
    return firstPath(first);
  };
  const entry = (node: BookNode): TocEntry => ({
    title: node.title,
    chapterIndex: indexOf(firstPath(node)),
    children: node.kind === "chapter" ? node.children.map(entry) : [],
  });
  const toc: TocEntry[] = [];
  if (tree.intro) toc.push({ title: tree.intro.title, chapterIndex: indexOf(tree.intro.path), children: [] });
  for (const node of tree.children) toc.push(entry(node));
  return toc;
}

function basenameNoExt(path: string): string {
  return path.replace(/\.md$/i, "").split("/").pop() ?? path;
}

function chapterFileName(index: number): string {
  return `chapter-${String(index + 1).padStart(2, "0")}.xhtml`;
}

function linkKeysFor(path: string): string[] {
  const noExt = path.replace(/\.md$/i, "");
  return [noExt.toLowerCase(), basenameNoExt(path).toLowerCase()];
}

function normalizeLinkTarget(target: string): string {
  const path = (parseLinkTarget(target)?.path ?? "").replace(/\.md$/i, "").trim();
  return (path.split("/").pop() ?? path).toLowerCase();
}

function chapterTitle(note: NoteData): string {
  return chapterTitleOf(note.frontmatter) ?? note.basename;
}

/** The picture types every EPUB reader understands (EPUB 3 core media types). Anything else stays out of the book. */
const EPUB_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/gif", "image/svg+xml", "image/webp"]);

interface ImageRef { id: string; href: string }

/** The pictures of one book: one file per content (kit media registry), each source read once per note that names it. */
function bookImages(read: AssemblerDeps["readImage"]) {
  const registry = createMediaRegistry();
  const seen = new Map<string, ImageRef | null>();
  const refs = new Map<string, ImageRef>();
  return {
    async resolve(src: string, sourcePath: string): Promise<ImageRef | null> {
      const key = `${sourcePath}\n${src}`;
      const known = seen.get(key);
      if (known !== undefined) return known;
      const got = await read(src, sourcePath);
      // The bytes decide the type (a JPEG named .png is a JPEG); the name and the declared type only fill the gap (SVG).
      const type = got ? sniffMediaType(got.data) ?? got.mediaType ?? mediaTypeForName(got.path) : null;
      let ref: ImageRef | null = null;
      if (got && type && EPUB_IMAGE_TYPES.has(type)) {
        const added = registry.add({ data: got.data, mediaType: type, name: got.path });
        ref = { id: `img-${added.hash.slice(0, 20)}`, href: added.href };
        refs.set(added.href, ref);
      }
      seen.set(key, ref);
      return ref;
    },
    assets(): ImageAsset[] {
      return registry.entries().map((e) => ({ id: refs.get(e.href)?.id ?? `img-${e.hash}`, href: e.href, mediaType: e.mediaType, data: e.data }));
    },
  };
}

/** Which chapters an export of `source` has: reads notes, draws nothing, writes nothing. */
export async function planBook(deps: AssemblerDeps, source: BookSource): Promise<BookPlan> {
  const missing: string[] = [];
  let frontmatter: Record<string, unknown> = {};
  let fallbackTitle = "Untitled";
  const plans: ChapterPlan[] = [];
  let metadataSourcePath = source.path;
  let kind: BookPlan["kind"] = "folder";

  let toc: TocEntry[] | undefined;
  let folderResolver: BookPlan["resolveFolderLink"] = null;

  if (source.kind === "folder") {
    const notes = new Map<string, NoteData>();
    for (const path of await deps.listFolderNotes(source.path)) {
      const note = await deps.readNote(path);
      if (note) notes.set(note.path, note);
      else missing.push(path);
    }
    const tree = buildBookTree(source.path, [...notes.values()].map(fileInputFromNote), source.options);
    const pages = flattenPages(tree);
    const indexByPath = new Map(pages.map((page, i) => [page.path, i]));
    fallbackTitle = tree.title;
    for (const page of pages) {
      plans.push({ title: page.title, body: notes.get(page.path)?.body ?? "", sourcePath: page.path });
    }
    toc = tocFromTree(tree, (path) => indexByPath.get(path) ?? 0);
    folderResolver = createLinkResolver(pages);
  } else {
    const root = await deps.readNote(source.path);
    if (!root) {
      throw new Error(`Cannot read note: ${source.path}`);
    }
    kind = isBookNote(root.frontmatter) ? "book" : "note";
    if (kind === "book") {
      frontmatter = root.frontmatter;
      fallbackTitle = root.basename;
      metadataSourcePath = root.path;
      const spine = parseEmbedSpine(root.body);
      // leading prose = book-note body with the embed lines removed
      const prose = root.body
        .split(/\r?\n/)
        .filter((line) => !/^!\[\[[^\]]+\]\]$/.test(line.trim()))
        .join("\n")
        .trim();
      if (prose) {
        plans.push({ title: root.basename, body: prose, sourcePath: root.path, bookText: true });
      }
      for (const entry of spine) {
        const path = deps.resolveNotePath(entry.target, root.path);
        const note = path ? await deps.readNote(path) : null;
        if (!note) {
          missing.push(entry.target);
          continue;
        }
        if (note.frontmatter["epub_exclude"] === true) continue;
        plans.push({ title: chapterTitle(note), body: note.body, sourcePath: note.path });
      }
    } else {
      // single note
      frontmatter = root.frontmatter;
      fallbackTitle = root.basename;
      metadataSourcePath = root.path;
      plans.push({ title: chapterTitle(root), body: root.body, sourcePath: root.path });
    }
  }

  return {
    kind,
    chapters: plans,
    missing,
    frontmatter,
    fallbackTitle,
    metadataSourcePath,
    ...(toc ? { toc } : {}),
    resolveFolderLink: folderResolver,
  };
}

export async function assembleBook(
  deps: AssemblerDeps,
  source: BookSource,
  opts: {
    defaultLanguage: string;
    rng?: () => number;
    /** Called before each file is drawn; `done` and `total` count the chapter notes (the book note's own text is not one). A throw stops the assembly. */
    beforeChapter?: (done: number, total: number, label: string) => Promise<void>;
  },
  planned?: BookPlan
): Promise<AssembledBook> {
  const outline = planned ?? (await planBook(deps, source));
  const { chapters: plans, frontmatter, fallbackTitle, metadataSourcePath, toc, resolveFolderLink: folderResolver } = outline;
  const missing = [...outline.missing];

  // Build the cross-chapter link map (path/basename -> chapter file).
  const linkMap = new Map<string, string>();
  plans.forEach((plan, i) => {
    for (const key of linkKeysFor(plan.sourcePath)) linkMap.set(key, chapterFileName(i));
  });

  const images = bookImages((src, sourcePath) => deps.readImage(src, sourcePath));
  let simplifiedCount = 0;
  const simplifiedKinds: Record<string, number> = {};
  const chapters: Chapter[] = [];
  const renderFindings: ChapterRenderFinding[] = [];

  const total = plans.filter((p) => !p.bookText).length;
  let done = 0;
  for (const plan of plans) {
    await opts.beforeChapter?.(done, total, plan.title);
    if (!plan.bookText) done++;
    const xhtml = await deps.renderMarkdown(plan.body, plan.sourcePath, async (rendered) => {
      for (const finding of rendered.findings) renderFindings.push({ notePath: plan.sourcePath, finding });
      const count = (kind: string): void => {
        simplifiedCount++;
        simplifiedKinds[kind] = (simplifiedKinds[kind] ?? 0) + 1;
      };
      for (const kind of rendered.dropped ?? []) count(kind);
      // Pre-resolve images so resolveImage can be synchronous.
      const srcToHref = new Map<string, string | null>();
      const imgs = rendered.root.querySelectorAll("img");
      for (let i = 0; i < imgs.length; i++) {
        const src = imgs[i]?.getAttribute("src") ?? "";
        if (srcToHref.has(src)) continue;
        const resolved = await images.resolve(src, plan.sourcePath);
        srcToHref.set(src, resolved ? resolved.href : null);
      }
      const ctx: RenderContext = {
        resolveImage: (src) => srcToHref.get(src) ?? null,
        resolveInternalLink: (target) => {
          if (folderResolver) {
            const hit = folderResolver(target, plan.sourcePath);
            return hit === null ? null : chapterFileName(hit);
          }
          return linkMap.get(normalizeLinkTarget(target)) ?? null;
        },
        onUnsupported: count,
      };
      return restoreCodeBlocks(domToXhtml(rendered.root, ctx), rendered.codes);
    });
    chapters.push({ title: plan.title, xhtml, sourcePath: plan.sourcePath });
  }

  const metadata = parseBookMetadata(frontmatter, {
    fallbackTitle,
    defaultLanguage: opts.defaultLanguage,
    rng: opts.rng,
  });

  // Cover: resolve the frontmatter cover image (if any) through the registry.
  let coverImageId: string | undefined;
  if (metadata.coverImagePath) {
    const resolved = await images.resolve(metadata.coverImagePath, metadataSourcePath);
    if (resolved) coverImageId = resolved.id;
  }

  const book: Book = {
    metadata,
    chapters,
    ...(toc ? { toc } : {}),
    images: images.assets(),
    coverImageId,
    css: DEFAULT_BOOK_CSS,
  };

  return { book, simplifiedCount, simplifiedKinds, missing, renderFindings };
}
