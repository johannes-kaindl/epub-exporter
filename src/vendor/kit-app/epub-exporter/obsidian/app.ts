// vendored from obsidian-kit@0.171.0, src/apps/epub-exporter/obsidian/app.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { Notice, TFile, TFolder, Menu, WorkspaceLeaf, type App, type Plugin } from "obsidian";
import { EXPORT_PROGRESS_STRINGS_DE, EXPORT_PROGRESS_STRINGS_EN, isExportCancelled, startExportProgress, type ExportProgress } from "../../../kit-obsidian/export-progress";
import { readObsidianLanguage } from "../../../kit-obsidian/plugin-language";
import { isInFolder } from "../../../kit/folder-scope";
import type { BookSource, ChapterRenderFinding } from "./book-assembler";
import { exportBook } from "./export";
import { renderNoteFindingMessage } from "../../../kit-obsidian/render-note-strings";
import { EXPORT_THEME_STRINGS_DE, EXPORT_THEME_STRINGS_EN, exportThemeProblemText, type ExportThemeProblem } from "../../../kit-obsidian/theme-export";
import type { ThemeSourceStore } from "../../../kit-obsidian/theme-source-store";
import { bookThemeStore } from "./theme";
import { sanitizeBase } from "../core/output-path";
import { EpubSettingTab } from "./settings-tab";
import { installUpdateOnShow, refreshSettingsTab } from "../../../kit-obsidian/settings_walker";
import { watchOutputTarget } from "../../../kit-obsidian/output-destination-setting";
import { coerceSettings, EpubExporterSettings, toFolderBookOptions } from "./settings";
import { getLang, pickLang, t } from "../../../kit/i18n";
import { EpubHubView, VIEW_TYPE_EPUB_HUB, resolveTargetFile, SidebarBridge } from "./hub-view";
import { NO_COPY_TEXT } from "./sidebar-render";
import { buildFolderSnapshot, buildSnapshot, resolveFolderSource } from "./sidebar-bridge";
import { executeFolderCopy, folderCopyTarget, planFolderCopy } from "../../../kit/folder-copy";
import { collectVaultEntries, createWorkCopyPort, WORK_COPY_TEMP_SUFFIX } from "./work-copy";
import { buildConsolidatePlan } from "../core/consolidate-plan";
import { prepareConsolidate, runPreparedConsolidate, gatherConsolidateInput } from "./consolidate";
import { ShareFailedError } from "./output";
import { createImportPort, folderMdBasenames, executeImport, type ImportResult } from "./import";
import { openNote } from "../../../kit-obsidian/open-note";
import { addOpenSidebarCommand, openSidebarView } from "../../../kit-obsidian/sidebar-view";
import { editNote } from "../../../kit-obsidian/edit-note";
import { errorMessage } from "../../../kit/error-message";
import { buildImportPlan } from "../core/import-plan";
import { ConsolidateModal } from "./consolidate-modal";
import { CoverModal } from "./cover-modal";
import { readImageGenerationApi } from "../../../kit-obsidian/capability-apis";
import { createCoverPort, generateCoverFor } from "./cover";
import { insertBookFrontmatter } from "./book-frontmatter";
import { createBookBase, writeBookOrder } from "./folder-order";
import { registerBoardView } from "./board-view";
import { confirmAction } from "../../../kit-obsidian/confirm";
import { cliState, epubCliActions } from "./cli";
import { registerCliActions } from "../../../kit-obsidian/cli-actions";
import { buildCoverPrompt } from "../core/cover-prompt";
import { ensureImageGenerationReady } from "../../../kit/image-generation-api";
import { reorderSpine } from "../core/spine-reorder";
import {
  isBookNote,
  parseBookMetadata,
  setCoverPrompt,
} from "../core/frontmatter";
import { splitFrontmatter } from "../../../kit/frontmatter";

/** Das Plugin hinter `mountEpubExporter`: Einstellungen, gewählter Ordner, Befehle, Menüs, Ansicht und die Abläufe, die mit Meldungen antworten. */
export class EpubExporterApp {
  readonly app: App;
  settings: EpubExporterSettings = coerceSettings(null);
  /** The folder the sidebar previews (set by the folder menu); `null` = the sidebar follows the active note. It ends by an
   *  explicit act (close button, another folder), never by switching notes. */
  folderSelection: string | null = null;

  constructor(readonly plugin: Plugin) {
    this.app = plugin.app;
  }

  private settingTab: EpubSettingTab | null = null;

  async load(): Promise<void> {
    await this.loadSettings();

    // The theme list of the settings tab; it is read when the tab draws and at each export, never at start.
    const themes: ThemeSourceStore = bookThemeStore(this.app, () => this.settings);
    const settingTab = new EpubSettingTab(this.app, this.plugin as unknown as Plugin & { settings: EpubExporterSettings; saveSettings: () => Promise<void> }, themes);
    this.plugin.addSettingTab(settingTab);
    this.settingTab = settingTab;
    // The cover row says whether the image provider is there: that is another plugin's state, so the list is read again whenever the tab shows.
    this.plugin.register(installUpdateOnShow(settingTab));
    // The shared output target (Settings Assistant) can change while the tab is open: the rows show the value that applies.
    watchOutputTarget(this.app, this.plugin, () => { refreshSettingsTab(settingTab); });

    // Ribbon opens the sidebar (spec §5.1 "per Ribbon erreichbar", matching the
    // sibling hub plugins). Export lives on the command, the sidebar button, and
    // the folder context menu — the ribbon is the panel's entry point, not an export.
    this.plugin.addRibbonIcon("book", t("ribbon.openSidebar"), () => { void this.openHub(); });

    this.plugin.addCommand({ id: "export-epub", name: t("cmd.export"), callback: () => { void this.exportActive(); } });
    this.plugin.addCommand({ id: "insert-book-frontmatter", name: t("cmd.insertFrontmatter"), callback: () => { void this.insertFrontmatterFor(this.app.workspace.getActiveFile()); } });

    this.plugin.registerView(VIEW_TYPE_EPUB_HUB, (leaf: WorkspaceLeaf) => new EpubHubView(leaf, this.makeBridge()));
    registerBoardView(this.plugin, () => this.settings);
    addOpenSidebarCommand(this.plugin, { id: "open-sidebar", lang: getLang(), open: () => { void this.openHub(); } });

    this.plugin.addCommand({
      id: "generate-cover",
      name: t("cmd.generateCover"),
      checkCallback: (checking) => {
        const f = this.app.workspace.getActiveFile();
        const fm = f ? (this.app.metadataCache.getFileCache(f)?.frontmatter ?? {}) : {};
        // Gated on the provider too, not just on the note: a command that is
        // listed but always fails is worse than one that is not listed.
        const ok = !!f && isBookNote(fm) && readImageGenerationApi(this.app) !== null;
        if (ok && !checking && f) void this.generateCover(f);
        return ok;
      },
    });

    this.plugin.addCommand({
      id: "consolidate-book",
      name: t("cmd.consolidate"),
      checkCallback: (checking: boolean) => {
        const f = this.app.workspace.getActiveFile();
        const ok = !!f && f.extension === "md" &&
          isBookNote(this.app.metadataCache.getFileCache(f)?.frontmatter ?? {});
        if (ok && !checking) void this.consolidateBook(f);
        return ok;
      },
    });

    // Right-click a folder → open the sidebar on it (preview, working copy, export); right-click a book note → consolidate it into a folder.
    this.plugin.registerEvent(
      this.app.workspace.on("file-menu", (menu: Menu, file) => {
        if (file instanceof TFolder) {
          menu.addItem((item) =>
            item.setTitle(t("cmd.createEpub")).setIcon("book").onClick(() => {
              void this.selectFolder(file.path);
            })
          );
        }
        if (file instanceof TFile && file.extension === "md" &&
            isBookNote(this.app.metadataCache.getFileCache(file)?.frontmatter ?? {})) {
          menu.addItem((item) =>
            item.setTitle(t("cmd.consolidate")).setIcon("folder-input").onClick(() => {
              void this.consolidateBook(file);
            })
          );
        }
      })
    );

    // The explorer is where the user renames: the folder mode follows a rename or move of the chosen folder or of any folder above it.
    // Registered here, before the sidebar's own listeners, so the selection is already the new path when the sidebar redraws.
    this.plugin.registerEvent(this.app.vault.on("rename", (file, oldPath: string) => { this.followRename(oldPath, file.path); }));

    // The commands at the Obsidian CLI (`epub-exporter:status` and the actions of `obsidian/cli.ts`); nothing on an app without the API.
    registerCliActions(this.plugin, epubCliActions(() => this.settings), { state: () => cliState(this.app, this.settings) });

    // Gotcha Z.37: never auto-open unconditionally — gated on the setting and onLayoutReady.
    this.app.workspace.onLayoutReady(() => {
      if (this.settings.openSidebarOnStartup) void this.openHub();
    });
  }

  async loadSettings(): Promise<void> {
    this.readSettings(await this.plugin.loadData());
  }

  /** data.json kam von außen (Sync): derselbe Prüfweg wie beim Start, ohne zu speichern. */
  reloadSettings(data: Record<string, unknown>): void {
    this.readSettings(data);
    if (this.settingTab) refreshSettingsTab(this.settingTab);
    void this.refreshHub();
  }

  private readSettings(raw: unknown): void {
    this.settings = coerceSettings(raw);
    // Fresh install (no persisted language yet): default the book language to
    // Obsidian's UI language (de/en) instead of the static "en" fallback. An
    // explicit user choice is preserved because its key is present in `raw`.
    const rawObj = (raw ?? {}) as Record<string, unknown>;
    if (rawObj.defaultLanguage === undefined) {
      this.settings.defaultLanguage = pickLang(readObsidianLanguage());
    }
  }
  async saveSettings(): Promise<void> {
    await this.plugin.saveData(this.settings);
    // The folder preview reads settings (number rule, intro pages, titles, working copy); an open sidebar must not keep the old reading.
    await this.refreshHub();
  }

  /** Redraws every open sidebar from the bridge's current state (a changed selection or setting is not an event the view sees itself). */
  async refreshHub(): Promise<void> {
    for (const leaf of this.app.workspace.getLeavesOfType(VIEW_TYPE_EPUB_HUB)) {
      if (leaf.view instanceof EpubHubView) await leaf.view.refresh();
    }
  }

  private async selectFolder(path: string): Promise<void> {
    this.folderSelection = path;
    await this.openHub();
    await this.refreshHub();
  }

  private async toggleWorkCopy(): Promise<void> {
    this.settings.useWorkCopy = !this.settings.useWorkCopy;
    await this.saveSettings(); // saves, then redraws the sidebar
  }

  private async createWorkCopy(): Promise<void> {
    const selection = this.folderSelection;
    if (selection === null) return;
    const copy = folderCopyTarget(this.settings.workDir, selection);
    if (!copy.ok) { new Notice(t(NO_COPY_TEXT[copy.reason])); return; }
    try {
      const plan = planFolderCopy(collectVaultEntries(this.app), selection, copy.path);
      if (plan === null) throw new Error(`no folder to copy: ${selection}`);
      const res = await executeFolderCopy(createWorkCopyPort(this.app), plan, copy.path, WORK_COPY_TEMP_SUFFIX);
      new Notice(t(res.created ? "notice.workCopyCreated" : "notice.workCopyExists", copy.path));
    } catch (e) {
      console.error("EPUB Exporter: working copy failed", e);
      new Notice(t("notice.workCopyFailed"));
    }
    await this.refreshHub();
  }

  /** Writes order and exclusion into the notes of what the sidebar previews: the working copy while that is on and exists,
   *  else the original, and the original only after a confirmation. */
  private async writeFolderOrder(): Promise<void> {
    const selection = this.folderSelection;
    if (selection === null) return;
    const { sourcePath, workCopy } = resolveFolderSource(this.app, selection, this.settings);
    if (sourcePath === selection) {
      const hint = workCopy.available ? t("modal.order.copyHint") : t("modal.order.noCopyHint");
      const ok = await confirmAction(this.app, {
        title: t("modal.order.title"),
        message: [t("modal.order.message", sourcePath), hint],
        confirmLabel: t("modal.order.confirm"),
        cancelLabel: t("modal.consolidate.cancel"),
        warning: false,
      });
      if (!ok) return;
    }
    try {
      const res = await writeBookOrder(this.app, sourcePath, this.settings);
      if (res === null) new Notice(t("notice.orderBusy"));
      else if (res.refused) new Notice(t("notice.orderRefused", res.failed.length, res.failed[0] ?? ""));
      else {
        new Notice(t("notice.orderWritten", res.written, res.unchanged));
        if (res.failed.length > 0) new Notice(t("notice.orderFailed", res.failed.length, res.failed[0] ?? ""));
      }
    } catch (e) {
      console.error("EPUB Exporter: writing the order failed", e);
      new Notice(t("notice.reorderFailed", errorMessage(e)));
    }
    await this.refreshHub();
  }

  private async createFolderBase(): Promise<void> {
    const selection = this.folderSelection;
    if (selection === null) return;
    const { sourcePath } = resolveFolderSource(this.app, selection, this.settings);
    try {
      const res = await createBookBase(this.app, sourcePath, {
        table: t("base.table"), cards: t("base.cards"), list: t("base.list"),
        board: t("base.board"), order: t("base.order"), exclude: t("base.exclude"), chapter: t("base.chapter"),
      });
      new Notice(t(res.created ? "notice.baseCreated" : "notice.baseExists", res.path));
      await openNote(this.app, res.path);
    } catch (e) {
      console.error("EPUB Exporter: creating the base failed", e);
      new Notice(t("notice.baseFailed"));
    }
  }

  private exportSelectedFolder(): void {
    const selection = this.folderSelection;
    if (selection === null) return;
    const { sourcePath } = resolveFolderSource(this.app, selection, this.settings);
    void this.exportSource({ kind: "folder", path: sourcePath, options: toFolderBookOptions(this.settings) });
  }

  private importSelectedFolder(): void {
    const folder = this.folderSelection === null ? null : this.app.vault.getFolderByPath(this.folderSelection);
    if (folder) void this.importFolder(folder);
  }

  private async closeFolderMode(): Promise<void> {
    this.folderSelection = null;
    await this.refreshHub();
  }

  // What the sidebar previews and therefore watches: the selected folder and its working copy; nothing without a selection.
  private previewedFolders(): string[] {
    const selection = this.folderSelection;
    if (selection === null) return [];
    const copy = folderCopyTarget(this.settings.workDir, selection);
    return copy.ok ? [selection, copy.path] : [selection];
  }

  // The selection is a vault path, and a rename or move of the folder (or of one above it) changes it: carry it over, not clear it.
  private followRename(oldPath: string, newPath: string): void {
    const selection = this.folderSelection;
    if (selection === null) return;
    if (isInFolder(selection, oldPath, { self: true })) {
      this.folderSelection = `${newPath}${selection.slice(oldPath.length)}`;
    }
  }

  private async snapshotForSidebar(): ReturnType<SidebarBridge["snapshot"]> {
    const selection = this.folderSelection;
    if (selection !== null) {
      if (this.app.vault.getFolderByPath(selection)) {
        return buildFolderSnapshot(this.app, selection, this.settings);
      }
      this.folderSelection = null; // the folder is gone: back to the active note
    }
    return buildSnapshot(this.app, this.settings.defaultLanguage);
  }

  private async exportActive(): Promise<void> {
    const file = this.app.workspace.getActiveFile();
    if (!file || file.extension !== "md") { new Notice(t("notice.noActiveNote")); return; }
    await this.exportSource({ kind: "note", path: file.path });
  }

  /** The export from the surface: the core returns what happened (`exportBook`), the notices are said here. */
  private async exportSource(source: BookSource): Promise<void> {
    // A book of several chapters takes a while to draw: the kit's notice with the count and a Cancel button. One chapter needs none.
    const shown: { progress?: ExportProgress } = {};
    try {
      const result = await exportBook(this.app, this.settings, source, undefined, {
        beforeChapter: async (done, total, label) => {
          if (total < 2) return;
          shown.progress ??= startExportProgress({ total, strings: getLang() === "de" ? EXPORT_PROGRESS_STRINGS_DE : EXPORT_PROGRESS_STRINGS_EN });
          await shown.progress.checkpoint({ done, label });
        },
        beforeWrite: () => shown.progress?.setPhase("writing"),
      });
      shown.progress?.close();
      if (!result.ok) {
        new Notice(t(result.reason === "window-hidden" ? "notice.renderHidden" : "notice.noChapters"));
        return;
      }
      if (result.savedPath !== null) new Notice(t("notice.saved", result.savedPath));
      if (result.missing.length > 0) new Notice(t("notice.brokenEmbed", result.missing.length));
      this.showRenderFindings(result.renderFindings);
      this.showThemeProblems(result.themeProblems);
      if (result.simplifiedCount > 0) {
        const top = Object.entries(result.simplifiedKinds).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([kind, n]) => `${kind} ${n}`).join(", ");
        console.debug("EPUB Exporter: simplified elements by kind", result.simplifiedKinds);
        new Notice(t("notice.simplified", result.simplifiedCount, top));
      }
    } catch (e) {
      if (isExportCancelled(e)) return;
      console.error("EPUB Exporter: export failed", e);
      if (!(e instanceof ShareFailedError)) new Notice(t("notice.exportFailed"));
    } finally {
      shown.progress?.close();
    }
  }

  /** What the chosen theme could not give, one notice each. */
  private showThemeProblems(problems: ExportThemeProblem[]): void {
    const texts = getLang() === "de" ? EXPORT_THEME_STRINGS_DE : EXPORT_THEME_STRINGS_EN;
    for (const problem of problems) new Notice(exportThemeProblemText(texts, problem));
  }

  /** At most three findings as notices, the rest counted; all of them in the console. */
  private showRenderFindings(renderFindings: ChapterRenderFinding[]): void {
    if (renderFindings.length === 0) return;
    console.warn("EPUB Exporter: render findings", renderFindings);
    const lang = getLang() === "de" ? "de" : "en";
    for (const r of renderFindings.slice(0, 3)) new Notice(t("notice.renderFinding", r.notePath, renderNoteFindingMessage(r.finding, { lang })));
    if (renderFindings.length > 3) new Notice(t("notice.renderFindingsMore", renderFindings.length - 3));
  }

  private async insertFrontmatterFor(file: TFile | null): Promise<void> {
    if (!file || file.extension !== "md") { new Notice(t("notice.noActiveNote")); return; }
    try {
      const result = await insertBookFrontmatter(this.app, file);
      if (!result.ok) {
        console.error("EPUB Exporter: frontmatter insert refused:", result.reason);
        new Notice(t("notice.fmFailed"));
        return;
      }
      new Notice(t(result.changed ? "notice.fmAdded" : "notice.fmUnchanged"));
    } catch (e) {
      console.error("EPUB Exporter: frontmatter insert failed", e);
      new Notice(t("notice.fmFailedWhy", errorMessage(e)));
    }
  }

  // Gather for preview only, then open the modal. The preview is gathered in "none"
  // asset mode: folderName/chapterCount/collision don't depend on asset mode, so this
  // avoids reading every chapter body just to compute a preview. The chosen asset mode
  // from the modal changes what needs gathering (image refs are only collected in full
  // mode), so runConsolidate re-gathers with the confirmed choice.
  /** Maps a provider failure onto a message that says what the USER can do. */
  private coverFailureNotice(reason: string): string {
    switch (reason) {
      case "busy": return t("notice.cover.busy");
      case "not-configured": return t("notice.cover.notConfigured");
      case "unreachable": return t("notice.cover.unreachable");
      case "model-not-downloaded": return t("notice.cover.modelMissing");
      case "no-gpu": return t("notice.cover.noGpu");
      default: return t("notice.cover.failed");
    }
  }

  // Readiness is resolved BEFORE the modal opens, not after the user has typed a
  // prompt: asking someone to describe a cover and only then admitting there is
  // no GPU wastes their effort at the worst possible moment.
  private async generateCover(file: TFile): Promise<void> {
    const fm = (this.app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Record<string, unknown>;
    if (!isBookNote(fm)) { new Notice(t("notice.notBookNote")); return; }

    const api = readImageGenerationApi(this.app);
    if (!api) { new Notice(t("notice.cover.noProvider")); return; }

    const status = await ensureImageGenerationReady(api);
    if (!status.ready) { new Notice(this.coverFailureNotice(status.reason ?? "failed")); return; }

    const meta = parseBookMetadata(fm, {
      fallbackTitle: file.basename,
      defaultLanguage: this.settings.defaultLanguage,
    });
    const prompt = buildCoverPrompt({
      title: meta.title,
      authors: meta.authors,
      coverPrompt: meta.coverPrompt,
    });

    new CoverModal(
      this.app,
      { prompt, hasCover: !!meta.coverImagePath, status },
      (choice, modal) => { void this.runCoverGeneration(file, api, choice, modal, prompt); }
    ).open();
  }

  /** A cover whose link did not reach the note. The next try with the same wish only adds the link. */
  private unlinkedCover: { file: TFile; prompt: string; width: number; height: number; imagePath: string } | null = null;

  private async runCoverGeneration(
    file: TFile,
    api: NonNullable<ReturnType<typeof readImageGenerationApi>>,
    choice: { prompt: string; size: { width: number; height: number } },
    modal: CoverModal,
    /** The text the dialog was opened with. */
    offered: string
  ): Promise<void> {
    const port = createCoverPort(this.app);
    const wish = { file, prompt: choice.prompt, width: choice.size.width, height: choice.size.height };
    const left = this.unlinkedCover;
    const again = left !== null && left.file === file && left.prompt === wish.prompt && left.width === wish.width && left.height === wish.height;
    let result;
    try {
      result = await generateCoverFor(port, api, {
        note: file,
        ...(again ? { made: left.imagePath } : {}),
        prompt: choice.prompt,
        width: choice.size.width,
        height: choice.size.height,
        onProgress: (pct, phase) => modal.reportProgress(pct, phase),
      });
    } catch (e) {
      console.error("EPUB Exporter: cover generation threw", e);
      modal.reportFailure(t("notice.cover.failedWhy", errorMessage(e)));
      return;
    }

    if (!result.ok) {
      if (result.message) console.error("EPUB Exporter: cover generation failed", result.message);
      if (result.reason === "not-linked") {
        this.unlinkedCover = { ...wish, imagePath: result.imagePath };
        modal.reportFailure(t("notice.cover.notLinked", result.imagePath, result.message));
        return;
      }
      // Reported IN the modal rather than as a Notice: the user is still standing
      // in front of it with a prompt they may want to adjust and retry.
      modal.reportFailure(this.coverFailureNotice(result.reason));
      return;
    }

    if (this.unlinkedCover?.file === file) this.unlinkedCover = null;

    // Only now, and only if the user actually changed it: storing a prompt that
    // was generated from the title would put a machine's phrasing into the note
    // and make the next run reuse it instead of re-deriving it.
    let promptLost = "";
    if (choice.prompt.trim() !== offered.trim()) {
      try {
        await port.updateFrontmatter(file.path, (block) => setCoverPrompt(block, choice.prompt));
      } catch (e) {
        // The cover itself is in the note: closing is right, only the remembered text is missing.
        console.error("EPUB Exporter: storing the cover prompt failed", e);
        promptLost = errorMessage(e);
      }
    }

    modal.close();
    new Notice(promptLost === "" ? t("notice.cover.done", result.imagePath) : t("notice.cover.promptLost", result.imagePath, promptLost));
  }

  private async consolidateBook(file: TFile): Promise<void> {
    const fm = (this.app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Record<string, unknown>;
    if (!isBookNote(fm)) { new Notice(t("notice.notBookNote")); return; }

    const assetMode = this.settings.consolidateAssetMode;
    let gathered: Awaited<ReturnType<typeof gatherConsolidateInput>>;
    try {
      gathered = await gatherConsolidateInput(this.app, file, "none", this.settings.defaultLanguage);
    } catch (e) {
      console.error("EPUB Exporter: consolidate gather failed", e);
      new Notice(t("notice.notBookNote"));
      return;
    }
    const { input } = gathered;
    const plan = buildConsolidatePlan(input);

    const preview = {
      folderName: plan.folderName,
      chapterCount: plan.chapters.length,
      // The planner suffixes on collision, so a changed folder name means a sibling existed.
      collision: plan.folderName !== sanitizeBase(input.bookTitle),
      defaultChapterMode: this.settings.consolidateChapterMode,
      defaultAssetMode: assetMode,
    };

    new ConsolidateModal(this.app, preview, (mode, assets) => {
      void this.runConsolidate(file, mode, assets);
    }).open();
  }

  private async runConsolidate(
    file: TFile,
    mode: "copy" | "move",
    assets: "full" | "cover" | "none"
  ): Promise<void> {
    try {
      const prepared = await prepareConsolidate(this.app, file, assets, this.settings.defaultLanguage);
      const res = await runPreparedConsolidate(this.app, prepared, mode);
      if (res.errors.length) {
        console.error("EPUB Exporter: consolidate problems", res.errors);
        new Notice(t("notice.consolidateErrors", res.errors.length));
      } else {
        new Notice(t("notice.consolidated", res.folderPath));
      }
      if (prepared.plan.skipped > 0) new Notice(t("notice.brokenEmbed", prepared.plan.skipped));
    } catch (e) {
      console.error("EPUB Exporter: consolidate failed", e);
      new Notice(t("notice.exportFailed"));
    }
  }

  private async importFolder(folder: TFolder): Promise<void> {
    const basenames = folderMdBasenames(this.app, folder.path);
    if (basenames.length === 0) { new Notice(t("notice.importEmpty")); return; }
    const plan = buildImportPlan(folder.name, basenames, this.settings.defaultLanguage);
    let res: ImportResult;
    try {
      res = await executeImport(createImportPort(this.app), folder.path, plan);
    } catch (e) {
      console.error("EPUB Exporter: import failed", e);
      new Notice(t("notice.importFailed"));
      return;
    }
    if (!res.created) { new Notice(t("notice.importExists")); return; }
    new Notice(t("notice.imported", res.notePath));
    await openNote(this.app, res.notePath);
  }

  makeBridge(): SidebarBridge {
    return {
      snapshot: () => this.snapshotForSidebar(),
      canGenerateCover: () => readImageGenerationApi(this.app) !== null,
      previewedFolders: () => this.previewedFolders(),
      handlers: {
        onFolderExport: () => this.exportSelectedFolder(),
        onFolderToggleWorkCopy: () => { void this.toggleWorkCopy(); },
        onFolderCreateWorkCopy: () => { void this.createWorkCopy(); },
        onFolderImport: () => this.importSelectedFolder(),
        onFolderWriteOrder: () => { void this.writeFolderOrder(); },
        onFolderCreateBase: () => { void this.createFolderBase(); },
        onFolderClose: () => { void this.closeFolderMode(); },
        onExport: () => {
          const file = resolveTargetFile(this.app);
          if (file) void this.exportSource({ kind: "note", path: file.path });
          else new Notice(t("notice.noActiveNote"));
        },
        onInsertFrontmatter: () => { void this.insertFrontmatterFor(resolveTargetFile(this.app)); },
        onConsolidate: () => {
          const f = resolveTargetFile(this.app);
          if (f) void this.consolidateBook(f);
          else new Notice(t("notice.noActiveNote"));
        },
        onReorder: (from, to, expectedCount) => this.reorderChapters(from, to, expectedCount),
        onGenerateCover: () => {
          const f = resolveTargetFile(this.app);
          if (f) void this.generateCover(f);
          else new Notice(t("notice.noActiveNote"));
        },
      },
    };
  }

  // Write the new chapter order straight into the book note's embed spine.
  // Through `editNote`: the note is typically open in the editor while the user
  // drags, and the change has to land in that editor, not only in the file.
  private async reorderChapters(from: number, to: number, expectedCount: number): Promise<void> {
    const file = resolveTargetFile(this.app);
    if (!file) { new Notice(t("notice.noActiveNote")); return; }
    // The lock only defers rerender/reorder requests, not the resolve step
    // above — if the main-area note changed underneath a deferred request,
    // resolveTargetFile could hand back a different, non-book file. expectedCount
    // catches every case where the chapter counts differ, but a same-count
    // non-book file (or a book note whose frontmatter was stripped meanwhile)
    // would slip past that guard, so re-check the target is still a book note
    // right before the one write path that rewrites a user's note.
    const fm = this.app.metadataCache.getFileCache(file)?.frontmatter ?? {};
    if (!isBookNote(fm)) { new Notice(t("notice.notBookNote")); return; }

    let conflict = false;
    try {
      await editNote(this.app, file, (data) => {
        // Reset on every invocation: editNote may run the callback again after a
        // concurrent write, and the flag must describe only the final attempt —
        // not a stale conflict from an earlier retry that then succeeded.
        conflict = false;
        // Indices count chapters in the body only — a YAML block value could
        // otherwise contribute a line that looks exactly like an embed.
        const { head, body } = splitFrontmatter(data);
        const res = reorderSpine(body, from, to, expectedCount);
        if (res.ok) return head + res.body;
        if (res.reason === "conflict") conflict = true;
        return null; // noop and out-of-range leave the file untouched
      });
    } catch (e) {
      console.error("EPUB Exporter: chapter reorder failed", e);
      new Notice(t("notice.reorderFailed", errorMessage(e)));
      return;
    }
    if (conflict) new Notice(t("notice.reorderConflict"));
  }

  async openHub(): Promise<void> {
    await openSidebarView(this.app.workspace, VIEW_TYPE_EPUB_HUB);
  }
}
