// vendored from obsidian-kit@0.164.3, src/apps/epub-exporter/core/board.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The kanban view over the book: one column per folder of the book, a card per page; a drag changes the order and the chapter.
import { buildBookTree, flattenPages, type BookNode, type BookTree, type FolderBookOptions, type FolderFileInput } from "./folder-tree";
import { orderPatches, type NoteOrderPatch } from "./book-order";

export interface BoardCard {
  path: string;
  title: string;
}

export interface BoardColumn {
  /** Folder below the book's folder; `""` is the folder itself. */
  folder: string;
  cards: BoardCard[];
}

const relativeFolder = (root: string, path: string): string => (root === "" ? path : path.slice(root.length + 1));

/** The columns in the order of the book: the root first, then every chapter depth first; a folder that lost all its pages keeps an empty column. */
export function boardColumns(rootPath: string, files: readonly FolderFileInput[], tree: BookTree): BoardColumn[] {
  const columns: BoardColumn[] = [];
  const add = (folder: string, intro: BoardCard | null, children: readonly BookNode[]): void => {
    const column: BoardColumn = { folder, cards: intro ? [{ path: intro.path, title: intro.title }] : [] };
    columns.push(column);
    for (const node of children) {
      if (node.kind === "page") column.cards.push({ path: node.path, title: node.title });
      else add(relativeFolder(rootPath, node.folderPath), node.intro, node.children);
    }
  };
  add("", tree.intro, tree.children);
  const known = new Set(columns.map((c) => c.folder));
  for (const f of files) {
    const below = relativeFolder(rootPath, f.path);
    const folder = below.includes("/") ? below.slice(0, below.lastIndexOf("/")) : "";
    if (!known.has(folder)) {
      known.add(folder);
      columns.push({ folder, cards: [] });
    }
  }
  return columns;
}

/** The `epub_chapter` of the book's own folder: a value that survives writing and reading (an empty one reads as "not set"). */
const TOP_LEVEL = "/";

/** The front matter to write after `path` was dropped into column `folder`, before the card `before` (`null`: at the end).
 *  Every page gets its new `epub_order`; only a change of column touches `epub_chapter`, and the way back to the page's own
 *  folder removes it. Nothing is excluded and no file moves. Empty when the move cannot be made as seen (`before` is not in the column). */
export function movePatches(
  rootPath: string,
  files: readonly FolderFileInput[],
  options: FolderBookOptions,
  path: string,
  folder: string,
  before: string | null,
): NoteOrderPatch[] {
  const tree = buildBookTree(rootPath, files, options);
  const place = new Map(flattenPages(tree).map((p, i) => [p.path, i + 1]));
  if (!place.has(path) || path === before) return [];
  const columns = boardColumns(rootPath, files, tree);
  const column = columns.find((c) => c.folder === folder);
  const current = columns.find((c) => c.cards.some((card) => card.path === path));
  if (!column || !current || (before !== null && !column.cards.some((c) => c.path === before))) return [];
  const below = relativeFolder(rootPath, path);
  const home = below.includes("/") ? below.slice(0, below.lastIndexOf("/")) : "";
  const changes = current.folder !== folder;
  const chapter = folder === "" ? TOP_LEVEL : folder;
  const others = column.cards.filter((c) => c.path !== path).map((c) => place.get(c.path) ?? 0);
  const at = before !== null ? (place.get(before) ?? 0) - 0.5 : others.length > 0 ? Math.max(...others) + 0.5 : (place.get(path) ?? 0);
  const moved = files.map((f): FolderFileInput => {
    if (!place.has(f.path)) return f;
    if (f.path !== path) return { ...f, order: place.get(f.path) ?? null };
    const next: FolderFileInput = { ...f, order: at };
    if (changes) {
      delete next.chapter;
      if (folder !== home) next.chapter = chapter;
    }
    return next;
  });
  const after = buildBookTree(rootPath, moved, options);
  // A folder hidden by the number prefix would swallow the page: nothing is written.
  if (!flattenPages(after).some((p) => p.path === path)) return [];
  return orderPatches(moved, after).map((p) => {
    const patch: NoteOrderPatch = { path: p.path, set: p.set, ensure: {} };
    if (p.path !== path || !changes) return patch;
    return folder === home ? { ...patch, remove: ["epub_chapter"] } : { ...patch, set: { ...p.set, epub_chapter: chapter } };
  });
}
