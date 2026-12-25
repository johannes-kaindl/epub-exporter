// vendored from obsidian-kit@0.171.0, src/apps/epub-exporter/core/book-order.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// What the folder mode writes into the notes (order and exclusion) and into the `.base` file that shows them.
import { flattenPages, type BookTree, type FolderFileInput } from "./folder-tree";

/** The Bases view type of the kanban board. */
export const BOARD_VIEW_TYPE = "epub-exporter-board";
/** The view option `bookBaseText` sets on its board view. */
export const BOOK_BASE_MARK = "epubBook";

export interface NoteOrderPatch {
  path: string;
  set: Record<string, { literal: string } | string>;
  /** Added only when the note has no value yet: a choice of the user stays. */
  ensure: Record<string, { literal: string }>;
  /** Keys taken out of the note. */
  remove?: string[];
}

/** One patch per page of the book: its place as `epub_order` (1, 2, …) and `epub_exclude: false`. A note the book leaves out
 *  (hidden by the name rule, or excluded) is not written: a rename must be able to bring it back. */
export function orderPatches(files: readonly FolderFileInput[], tree: BookTree): NoteOrderPatch[] {
  const known = new Set(files.map((f) => f.path));
  return flattenPages(tree)
    .filter((p) => known.has(p.path))
    .map((p, i) => ({ path: p.path, set: { epub_order: { literal: String(i + 1) } }, ensure: { epub_exclude: { literal: "false" } } }));
}

export interface BaseNames {
  table: string;
  cards: string;
  list: string;
  board: string;
  order: string;
  exclude: string;
  chapter: string;
}

/** The text of the book's `.base`: the notes below the folder the file lies in (so a working copy of the folder shows its own),
 *  as a table, cards, a list and the board over `epub_order`, `epub_exclude` and `epub_chapter`. */
export function bookBaseText(names: BaseNames): string {
  const q = (s: string): string => JSON.stringify(s);
  const view = (type: string, name: string): string[] => [
    `  - type: ${type}`,
    `    name: ${q(name)}`,
    "    order:",
    ...["file.name", "file.folder", "epub_order", "epub_exclude", "epub_chapter"].map((p) => `      - ${p}`),
    "    sort:",
    "      - property: epub_order",
    "        direction: ASC",
    "      - property: file.name",
    "        direction: ASC",
  ];
  return [
    "filters:",
    "  and:",
    "    - file.inFolder(this.file.folder)",
    '    - file.ext == "md"',
    "properties:",
    "  note.epub_order:",
    `    displayName: ${q(names.order)}`,
    "  note.epub_exclude:",
    `    displayName: ${q(names.exclude)}`,
    "  note.epub_chapter:",
    `    displayName: ${q(names.chapter)}`,
    "views:",
    ...view("table", names.table),
    ...view("cards", names.cards),
    ...view("list", names.list),
    ...view(BOARD_VIEW_TYPE, names.board),
    // Only a view with this mark writes: the board in any other base of the vault reads.
    `    ${BOOK_BASE_MARK}: true`,
    "",
  ].join("\n");
}
