// vendored from obsidian-kit@0.171.0, src/apps/epub-exporter/obsidian/board-view.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// The Bases view "EPUB chapters": the book of the folder the `.base` lies in, one column per chapter. It writes only front matter,
// only in a base `bookBaseText` made, and asks before it writes into notes outside the working directory.
import { errorMessage } from "../../../kit/error-message";
import { BasesView, Notice, type Plugin, type QueryController, type TFile } from "obsidian";
import { confirmAction } from "../../../kit-obsidian/confirm";
import { isInFolder } from "../../../kit/folder-scope";
import { t } from "../../../kit/i18n";
import { boardColumns, movePatches, type BoardColumn } from "../core/board";
import { BOARD_VIEW_TYPE, BOOK_BASE_MARK } from "../core/book-order";
import { buildBookTree } from "../core/folder-tree";
import { applyPatches, readFolderFiles, withFolderLock, type OrderResult } from "./folder-order";
import { toFolderBookOptions, type EpubExporterSettings } from "./settings";

const DRAG_TYPE = "application/x-epub-exporter-card";

interface Book {
  /** `""` is the vault root. */
  folder: string;
  writable: boolean;
}

class EpubBoardView extends BasesView {
  type: string = BOARD_VIEW_TYPE;
  private readonly root: HTMLElement;
  private columns: BoardColumn[] = [];
  private focusPath: string | null = null;
  private writable = false;
  private run = 0;

  constructor(
    controller: QueryController,
    containerEl: HTMLElement,
    private readonly settings: () => EpubExporterSettings,
    /** Folders the user has agreed to write into, for this session. */
    private readonly confirmed: Set<string>,
  ) {
    super(controller);
    this.root = containerEl.createDiv({ cls: "epub-board" });
  }

  onDataUpdated(): void {
    void this.draw();
  }

  /** The folder of the file in the leaf that holds this view (not of the active file). Inside a note that is the note's folder,
   *  as `this.file` of the base's filter is, and the view only reads. */
  private book(): Book | null {
    const files: TFile[] = [];
    this.app.workspace.iterateAllLeaves((leaf) => {
      const view = leaf.view as unknown as { containerEl?: HTMLElement; file?: TFile | null };
      if (view.file && view.containerEl?.contains(this.root)) files.push(view.file);
    });
    const file = files[0];
    if (!file) return null;
    const dir = file.parent?.path ?? "";
    const folder = dir === "/" ? "" : dir;
    return { folder, writable: folder !== "" && file.extension === "base" && this.config.get(BOOK_BASE_MARK) === true };
  }

  private async draw(): Promise<void> {
    const run = ++this.run;
    const root = this.root;
    try {
      const book = this.book();
      if (book === null) return;
      const { files } = await readFolderFiles(this.app, book.folder || "/");
      if (run !== this.run) return;
      this.writable = book.writable;
      this.columns = boardColumns(book.folder, files, buildBookTree(book.folder, files, toFolderBookOptions(this.settings())));
      root.empty();
      root.createDiv({ cls: "epub-board-folder", text: t("board.folder", book.folder || "/") });
      root.createDiv({ cls: "epub-board-hint", text: t(book.writable ? "board.hint" : "board.readonly") });
      const row = root.createDiv({ cls: "epub-board-columns" });
      this.columns.forEach((column, c) => this.drawColumn(row, column, c));
    } catch (e) {
      console.error("EPUB Exporter: drawing the chapters failed", e);
      root.empty();
      root.createDiv({ cls: "epub-board-error", text: t("board.loadFailed") });
    }
  }

  private drawColumn(row: HTMLElement, column: BoardColumn, c: number): void {
    const el = row.createDiv({ cls: "epub-board-column", attr: { "data-folder": column.folder } });
    el.createDiv({ cls: "epub-board-column-title", text: column.folder === "" ? t("board.root") : column.folder });
    if (this.writable) this.acceptDrop(el, column.folder, null);
    if (column.cards.length === 0) el.createDiv({ cls: "epub-board-hint", text: t("board.empty") });
    column.cards.forEach((card, i) => {
      const item = el.createDiv({ cls: "epub-board-card", text: card.title, attr: { tabindex: "0", title: card.path, "data-path": card.path } });
      if (card.path === this.focusPath) {
        this.focusPath = null;
        item.focus();
      }
      if (!this.writable) return;
      item.draggable = true;
      item.addEventListener("dragstart", (e) => { e.dataTransfer?.setData(DRAG_TYPE, card.path); });
      this.acceptDrop(item, column.folder, card.path);
      item.addEventListener("keydown", (e) => {
        if (!e.altKey) return;
        const to = (folder: string, before: string | null): void => {
          e.preventDefault();
          void this.move(card.path, folder, before);
        };
        if (e.key === "ArrowUp" && i > 0) to(column.folder, column.cards[i - 1]?.path ?? null);
        else if (e.key === "ArrowDown" && i < column.cards.length - 1) to(column.folder, column.cards[i + 2]?.path ?? null);
        else if (e.key === "ArrowLeft" && c > 0) to(this.columns[c - 1]?.folder ?? "", null);
        else if (e.key === "ArrowRight" && c < this.columns.length - 1) to(this.columns[c + 1]?.folder ?? "", null);
      });
    });
  }

  private acceptDrop(el: HTMLElement, folder: string, before: string | null): void {
    el.addEventListener("dragover", (e) => {
      if (!e.dataTransfer?.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.stopPropagation();
      el.addClass("is-drop-target");
    });
    el.addEventListener("dragleave", () => el.removeClass("is-drop-target"));
    el.addEventListener("drop", (e) => {
      const path = e.dataTransfer?.getData(DRAG_TYPE);
      if (!path) return;
      e.preventDefault();
      e.stopPropagation();
      el.removeClass("is-drop-target");
      void this.move(path, folder, before);
    });
  }

  private async move(path: string, target: string, before: string | null): Promise<void> {
    const book = this.book();
    if (!book?.writable) return;
    const { folder } = book;
    try {
      const workDir = this.settings().workDir;
      const inCopy = workDir !== "" && isInFolder(folder, workDir, { self: true });
      if (!inCopy && !this.confirmed.has(folder)) {
        const ok = await confirmAction(this.app, {
          title: t("board.confirm.title"),
          message: t("board.confirm.message", folder),
          confirmLabel: t("modal.order.confirm"),
          cancelLabel: t("modal.consolidate.cancel"),
          warning: false,
        });
        if (!ok) return;
        this.confirmed.add(folder);
      }
      const res = await withFolderLock(this.app, folder, async (): Promise<OrderResult> => {
        const { files, failed } = await readFolderFiles(this.app, folder);
        if (failed.length > 0) return { written: 0, unchanged: 0, failed, refused: true };
        return applyPatches(this.app, movePatches(folder, files, toFolderBookOptions(this.settings()), path, target, before));
      });
      if (res === null) new Notice(t("notice.orderBusy"));
      else if (res.failed.length > 0) new Notice(t(res.refused ? "notice.orderRefused" : "notice.orderFailed", res.failed.length, res.failed[0] ?? ""));
      this.focusPath = path;
    } catch (e) {
      console.error("EPUB Exporter: moving a page failed", e);
      new Notice(t("notice.reorderFailed", errorMessage(e)));
    }
    await this.draw();
  }
}

export function registerBoardView(plugin: Plugin, settings: () => EpubExporterSettings): void {
  const confirmed = new Set<string>();
  plugin.registerBasesView(BOARD_VIEW_TYPE, {
    name: t("base.board"),
    icon: "square-kanban",
    factory: (controller: QueryController, containerEl: HTMLElement) => new EpubBoardView(controller, containerEl, settings, confirmed),
  });
}
