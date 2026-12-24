// vendored from obsidian-kit@0.164.3, src/apps/epub-exporter/core/folder-tree.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { firstHeadingText } from "../../../kit/heading-title";
import { buildFolderTree, pageTitle, type FolderTreeNode } from "../../../kit/folder-tree";
import { buildFmIndex, getField } from "../../../kit/frontmatter-field";
import { noteName } from "../../../kit/rel-path";
import { chapterTitleOf } from "./frontmatter";

export interface FolderBookOptions {
  /** Read a number in front of a name as order (and `0` as "hide"); off = plain natural order of the full name. */
  numberPrefix: boolean;
  /** Names (without extension, case-insensitive, `{{folder_name}}` allowed) of the page that opens a chapter. */
  introNames: string[];
  /** A page's title is its first heading; off = its file name. */
  titleFromHeading: boolean;
}

/** What a folder export does without any setting: natural order of the full names, no intro page, title from the first heading. */
export const DEFAULT_FOLDER_OPTIONS: FolderBookOptions = { numberPrefix: false, introNames: [], titleFromHeading: true };

export interface FolderFileInput {
  path: string;
  /** `chapter_title` from the frontmatter, if a non-empty string. */
  chapterTitle: string | null;
  /** First heading of the body, as plain text. */
  headingTitle: string | null;
  /** `epub_exclude: true`. */
  excluded: boolean;
  /** `epub_order`: a number that comes before the name rule. */
  order?: number | null;
  /** `epub_chapter`: the folder below the root (`"/"` = the root itself) the page belongs to in the book instead of its own. */
  chapter?: string | null;
}

export interface PageNode {
  kind: "page";
  path: string;
  title: string;
}

export interface ChapterNode {
  kind: "chapter";
  title: string;
  folderPath: string;
  intro: PageNode | null;
  children: BookNode[];
}

export type BookNode = PageNode | ChapterNode;

export interface BookTree {
  title: string;
  intro: PageNode | null;
  children: BookNode[];
  /** Items hidden by the name rule (a hidden folder counts once, not per page). Excluded pages do not count. */
  hiddenCount: number;
}

function toNode(node: FolderTreeNode): BookNode {
  if (node.kind === "page") return node;
  return { kind: "chapter", title: node.title, folderPath: node.folderPath, intro: node.intro, children: node.children.map(toNode) };
}

/** The path the tree sees for a page: `epub_chapter` files it under another folder that exists in the book's folder; the note
 *  itself stays where it is. A name already taken there gets a suffix that only the grouping sees. */
function filedPaths(rootPath: string, files: readonly FolderFileInput[]): { filed: Map<string, string>; suffixed: Set<string> } {
  const root = rootPath === "" ? "" : `${rootPath}/`;
  const folders = new Set<string>([""]);
  for (const f of files) {
    const parts = f.path.slice(root.length).split("/").slice(0, -1);
    parts.forEach((_, i) => folders.add(parts.slice(0, i + 1).join("/")));
  }
  const taken = new Set(files.map((f) => f.path));
  const filed = new Map<string, string>(); // the path the tree sees -> the real path
  const suffixed = new Set<string>(); // of those, the ones whose name was changed to keep it apart
  for (const f of files) {
    const wanted = f.chapter ? f.chapter.replace(/^\/+|\/+$/g, "") : undefined;
    const name = f.path.slice(f.path.lastIndexOf("/") + 1);
    const home = f.path.slice(root.length, Math.max(root.length, f.path.length - name.length - 1));
    let seen = f.path;
    if (wanted !== undefined && wanted !== home && folders.has(wanted)) {
      seen = `${root}${wanted === "" ? "" : `${wanted}/`}${name}`;
      for (let n = 2; taken.has(seen); n++) seen = `${root}${wanted === "" ? "" : `${wanted}/`}${name.replace(/\.md$/i, "")} (${n}).md`;
      if (!seen.endsWith(`/${name}`) && seen !== name) suffixed.add(seen);
      taken.add(seen);
    }
    filed.set(seen, f.path);
  }
  return { filed, suffixed };
}

/** Puts the items of a level with an `epub_order` (their own, or the lowest one inside a chapter) first, by that number; the rest keep the order of the name rule. */
function orderNodes(nodes: BookNode[], orderOf: ReadonlyMap<string, number>): number {
  const lowest = (node: BookNode): number => {
    if (node.kind === "page") return orderOf.get(node.path) ?? Infinity;
    const inside = orderNodes(node.children, orderOf);
    return Math.min(inside, node.intro ? (orderOf.get(node.intro.path) ?? Infinity) : Infinity);
  };
  const keyed = nodes.map((node) => ({ node, key: lowest(node) }));
  keyed.sort((a, b) => (a.key === b.key ? 0 : a.key < b.key ? -1 : 1));
  nodes.splice(0, nodes.length, ...keyed.map((k) => k.node));
  return keyed[0]?.key ?? Infinity;
}

/** Builds the book tree for a folder: every `.md` in `files` under `rootPath`, ordered and titled by the rules of the options.
 *  Folders come from the paths (or `epub_chapter`). The rules are the kit's `buildFolderTree` (order by code point, never by the device's locale);
 *  a group of the kit is a chapter of the book. `epub_order` goes before the name rule. */
export function buildBookTree(rootPath: string, files: readonly FolderFileInput[], options: FolderBookOptions): BookTree {
  const { filed, suffixed } = filedPaths(rootPath, files);
  const byReal = new Map(files.map((f) => [f.path, f]));
  const tree = buildFolderTree(
    rootPath,
    Array.from(filed, ([seen, real]) => {
      const f = byReal.get(real);
      // A suffix that only the grouping needs never reaches a title: the title is the one the note's own name gives.
      const title = suffixed.has(seen)
        ? pageTitle({ frontmatter: { chapter_title: f?.chapterTitle }, headingTitle: f?.headingTitle ?? null, name: noteName(real) }, { ...options, fields: { title: ["chapter_title"] } })
        : f?.chapterTitle;
      return { path: seen, headingTitle: f?.headingTitle, frontmatter: { chapter_title: title, epub_exclude: f?.excluded } };
    }),
    { ...options, fields: { title: ["chapter_title"], exclude: ["epub_exclude"] } }
  );
  const real = (node: BookNode): BookNode => {
    if (node.kind === "page") return { ...node, path: filed.get(node.path) ?? node.path };
    return { ...node, intro: node.intro && (real(node.intro) as PageNode), children: node.children.map(real) };
  };
  const children = tree.children.map(toNode).map(real);
  const orderOf = new Map<string, number>();
  for (const f of files) if (typeof f.order === "number") orderOf.set(f.path, f.order);
  orderNodes(children, orderOf);
  const intro = tree.intro && (real(tree.intro) as PageNode);
  return { title: tree.title, intro, children, hiddenCount: tree.hiddenCount };
}

/** Reading order: the root intro first, then depth first with a chapter's intro before its children. */
export function flattenPages(tree: BookTree): PageNode[] {
  const pages: PageNode[] = [];
  if (tree.intro) pages.push(tree.intro);
  const walk = (nodes: readonly BookNode[]): void => {
    for (const node of nodes) {
      if (node.kind === "page") {
        pages.push(node);
        continue;
      }
      if (node.intro) pages.push(node.intro);
      walk(node.children);
    }
  };
  walk(tree.children);
  return pages;
}

/** The input for one note: `chapter_title`, `epub_exclude: true`, `epub_order`, `epub_chapter` and the first heading of the body (no frontmatter). */
export function fileInputFromNote(note: { path: string; frontmatter: Record<string, unknown>; body: string }): FolderFileInput {
  const fm = buildFmIndex(note.frontmatter);
  const order = getField(fm, ["epub_order"]);
  const chapter = getField(fm, ["epub_chapter"]);
  const number = typeof order === "number" ? order : typeof order === "string" && order.trim() !== "" ? Number(order) : NaN;
  return {
    path: note.path,
    chapterTitle: chapterTitleOf(note.frontmatter),
    headingTitle: firstHeadingText(note.body),
    excluded: getField(fm, ["epub_exclude"]) === true,
    ...(Number.isFinite(number) ? { order: number } : {}),
    ...(typeof chapter === "string" && chapter.trim() !== "" ? { chapter: chapter.trim() } : {}),
  };
}
