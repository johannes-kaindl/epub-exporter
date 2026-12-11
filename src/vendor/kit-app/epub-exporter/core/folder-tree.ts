// vendored from obsidian-kit@0.149.0, src/apps/epub-exporter/core/folder-tree.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { firstHeadingText } from "../../../kit/heading-title";
import { buildFolderTree, type FolderTreeNode } from "../../../kit/folder-tree";
import { buildFmIndex, getField } from "../../../kit/frontmatter-field";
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

/** Builds the book tree for a folder: every `.md` in `files` under `rootPath`, ordered and titled by the rules of the options.
 *  Folders come from the paths. The rules are the kit's `buildFolderTree` (order by code point, never by the device's locale);
 *  a group of the kit is a chapter of the book. */
export function buildBookTree(rootPath: string, files: readonly FolderFileInput[], options: FolderBookOptions): BookTree {
  const tree = buildFolderTree(
    rootPath,
    files.map((f) => ({ path: f.path, headingTitle: f.headingTitle, frontmatter: { chapter_title: f.chapterTitle, epub_exclude: f.excluded } })),
    { ...options, fields: { title: ["chapter_title"], exclude: ["epub_exclude"] } }
  );
  return { title: tree.title, intro: tree.intro, children: tree.children.map(toNode), hiddenCount: tree.hiddenCount };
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

/** The input for one note: `chapter_title`, `epub_exclude: true` and the first heading of the body (no frontmatter). */
export function fileInputFromNote(note: { path: string; frontmatter: Record<string, unknown>; body: string }): FolderFileInput {
  return {
    path: note.path,
    chapterTitle: chapterTitleOf(note.frontmatter),
    headingTitle: firstHeadingText(note.body),
    excluded: getField(buildFmIndex(note.frontmatter), ["epub_exclude"]) === true,
  };
}
