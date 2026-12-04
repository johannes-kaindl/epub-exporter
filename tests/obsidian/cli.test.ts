// The plugin's commands at the Obsidian CLI, wired through the real `onload` against the kit mock (`runCli` stands in for the
// CLI). The vault is invented. Reading notes is the plugin's real code; only the drawing of a chapter is replaced, since node has
// no Obsidian renderer. What only the real CLI can show is not claimed here.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";

vi.mock("obsidian", async () => await import("../vendor/kit/obsidian-mock"));

const drawing = vi.hoisted(() => ({ findings: [] as Array<{ kind: string; ms?: number; target?: string }>, drawn: 0, during: null as null | (() => void) }));
vi.mock("../../src/obsidian/deps", async (original) => {
  const real = await original<typeof import("../../src/obsidian/deps")>();
  return {
    createAssemblerDeps: (app: App) => ({
      ...real.createAssemblerDeps(app),
      async renderMarkdown(markdown: string, _sourcePath: string, use: (r: unknown) => Promise<unknown>) {
        drawing.drawn++;
        drawing.during?.();
        const root = document.createElement("div");
        root.textContent = markdown;
        return use({ root, codes: [], findings: drawing.findings });
      },
    }),
  };
});

import { Plugin, TFile, TFolder, makeFakeApp, runCli } from "../vendor/kit/obsidian-mock";
import EpubExporterPlugin from "../../src/main";
import { cliState, epubCliActions } from "../../src/obsidian/cli";
import { coerceSettings } from "../../src/obsidian/settings";
import { registerCliActions } from "../../src/vendor/kit-obsidian/cli-actions";
import { validateCliEnvelope, validateCliStatus } from "../../src/vendor/kit/cli-contract";

const COMMANDS = ["epub-exporter:status", "epub-exporter:chapters", "epub-exporter:export", "epub-exporter:insert-frontmatter"];
const MANIFEST = { id: "epub-exporter", name: "EPUB Exporter", version: "9.9.9" };

interface Note { body: string; frontmatter?: Record<string, unknown> }

const NOTES: Record<string, Note> = {
  "shelf/Garden.md": { body: "A foreword.\n![[Seeds]]\n![[Weeds]]\n![[Nowhere]]", frontmatter: { epub: true, title: "Garden Book" } },
  "shelf/parts/Seeds.md": { body: "seeds", frontmatter: { chapter_title: "About seeds" } },
  "shelf/parts/Weeds.md": { body: "weeds", frontmatter: { epub_exclude: true } },
  "Loose.md": { body: "just a note" },
  "Hollow.md": { body: "![[Nowhere]]", frontmatter: { epub: true } },
  "trail/one.md": { body: "# First stop\ntext" },
  "trail/two.md": { body: "text" },
  "twin/a/Twin.md": { body: "a" },
  "twin/b/Twin.md": { body: "b" },
};

/** An in-memory vault with every way of writing recorded in `writes`. */
function vault(notes: Record<string, Note> = NOTES, extraFiles: string[] = ["shelf/pic.png"]) {
  const app = makeFakeApp();
  const entries = new Map<string, TFile | TFolder>();
  const text = new Map<string, string>();
  const binary = new Set<string>();
  const writes: string[] = [];
  const root = new TFolder("/");
  const folderAt = (path: string): TFolder => {
    if (path === "" || path === "/") return root;
    const known = entries.get(path);
    if (known instanceof TFolder) return known;
    const folder = new TFolder(path);
    entries.set(path, folder);
    const parent = folderAt(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
    folder.parent = parent;
    parent.children.push(folder);
    return folder;
  };
  const fileAt = (path: string, content: string): TFile => {
    const file = new TFile(path);
    const parent = folderAt(path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : "");
    file.parent = parent;
    parent.children.push(file);
    entries.set(path, file);
    text.set(path, content);
    return file;
  };
  const frontmatter = new Map<string, Record<string, unknown>>();
  for (const [path, note] of Object.entries(notes)) {
    const block = note.frontmatter ? `---\n${Object.entries(note.frontmatter).map(([k, v]) => `${k}: ${JSON.stringify(v)}`).join("\n")}\n---\n` : "";
    fileAt(path, `${block}${note.body}`);
    frontmatter.set(path, note.frontmatter ?? {});
  }
  for (const path of extraFiles) fileAt(path, "");
  const files = (): TFile[] => [...entries.values()].filter((e): e is TFile => e instanceof TFile);

  app.vault.getAbstractFileByPath.mockImplementation((p: string) => (p === "/" ? root : entries.get(p) ?? null));
  app.vault.getRoot.mockReturnValue(root);
  app.vault.getFiles.mockImplementation(files);
  app.vault.getAllLoadedFiles = () => [root, ...entries.values()];
  app.vault.read.mockImplementation(async (f: TFile) => text.get(f.path) ?? "");
  app.vault.cachedRead.mockImplementation(async (f: TFile) => text.get(f.path) ?? "");
  app.vault.process = vi.fn(async (f: TFile, fn: (t: string) => string) => {
    const next = fn(text.get(f.path) ?? "");
    writes.push(`process ${f.path}`);
    text.set(f.path, next);
    return next;
  });
  app.vault.modify.mockImplementation(async (f: TFile) => { writes.push(`modify ${f.path}`); });
  app.vault.create.mockImplementation(async (p: string) => { writes.push(`create ${p}`); return fileAt(p, ""); });
  app.vault.createFolder = vi.fn(async (p: string) => { writes.push(`folder ${p}`); return folderAt(p); });
  app.vault.adapter.exists.mockImplementation(async (p: string) => entries.has(p) || binary.has(p));
  app.vault.adapter.mkdir.mockImplementation(async (p: string) => { writes.push(`mkdir ${p}`); folderAt(p); });
  app.vault.adapter.write.mockImplementation(async (p: string) => { writes.push(`write ${p}`); });
  app.vault.adapter.writeBinary.mockImplementation(async (p: string) => { writes.push(`writeBinary ${p}`); binary.add(p); });
  const config = { attachmentFolderPath: "/" as unknown };
  app.vault.getConfig = (key: string) => (config as Record<string, unknown>)[key];
  app.metadataCache.getFileCache.mockImplementation((f: TFile) => ({ frontmatter: frontmatter.get(f.path) ?? {} }));
  app.metadataCache.getFirstLinkpathDest.mockImplementation((name: string) =>
    files().find((f) => f.path === name || f.path === `${name}.md`) ?? files().find((f) => f.name === name || f.basename === name) ?? null);
  // Like Obsidian (read in the app bundle): it CREATES a missing attachment folder, and it returns a free name.
  const askedAttachment = vi.fn(async (name: string, sourcePath: string) => {
    const configured = String(config.attachmentFolderPath);
    const source = entries.get(sourcePath);
    const dir = source instanceof TFile && source.parent !== root ? source.parent.path : "";
    let folder = configured === "/" ? "" : configured;
    if (configured === "./") folder = dir;
    else if (configured.startsWith("./")) folder = `${dir === "" ? "" : `${dir}/`}${configured.slice(2)}`;
    if (folder !== "" && !entries.has(folder)) await app.vault.createFolder(folder);
    const at = (n: string) => (folder === "" ? n : `${folder}/${n}`);
    let free = at(name);
    for (let i = 1; entries.has(free) || binary.has(free); i++) free = at(name.replace(/\.epub$/, ` ${i}.epub`));
    return free;
  });
  app.fileManager.getAvailablePathForAttachment = askedAttachment;
  return { app, entries, text, binary, writes, config, askedAttachment, fileAt, folderAt };
}

async function load(settings: Record<string, unknown> = {}, notes?: Record<string, Note>) {
  const v = vault(notes);
  const plugin = new EpubExporterPlugin(v.app as never, MANIFEST as never);
  const mock = plugin as unknown as Plugin;
  await mock.saveData({ defaultLanguage: "en", ...settings });
  const saved = vi.spyOn(mock, "saveData");
  await plugin.onload();
  return { ...v, plugin, mock, saved };
}

type Answer = Record<string, any>;

async function json(plugin: unknown, action: string, params: Record<string, string> = {}): Promise<Answer> {
  const out = await runCli(plugin, `epub-exporter:${action}`, { ...params, format: "json" });
  const parsed: unknown = JSON.parse(out);
  expect(validateCliEnvelope(parsed), out).toEqual([]);
  return parsed as Answer;
}
const text = (plugin: unknown, action: string, params: Record<string, string> = {}) => runCli(plugin, `epub-exporter:${action}`, params);

beforeEach(() => {
  drawing.findings = [];
  drawing.drawn = 0;
  drawing.during = null;
  (globalThis as unknown as { activeDocument: unknown }).activeDocument = { visibilityState: "visible" };
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "debug").mockImplementation(() => undefined);
});
afterEach(() => { vi.restoreAllMocks(); });

const hide = () => { (globalThis as unknown as { activeDocument: unknown }).activeDocument = { visibilityState: "hidden" }; };

describe("cli: what is registered", () => {
  it("onload binds the status command and the three actions, with no defect", async () => {
    const { mock } = await load();
    expect(Object.keys(mock.cliHandlers)).toEqual(COMMANDS);
    const fresh = new Plugin(makeFakeApp(), MANIFEST);
    const registered = registerCliActions(fresh as never, epubCliActions(() => coerceSettings(null)), { state: () => cliState(coerceSettings(null)) });
    expect(registered).toEqual({ available: true, commands: COMMANDS, defects: [] });
    expect(Object.keys(mock.cliHandlers["epub-exporter:export"]?.flags ?? {})).toEqual(["path", "file", "folder", "dry-run", "format"]);
    expect(Object.keys(mock.cliHandlers["epub-exporter:insert-frontmatter"]?.flags ?? {})).toEqual(["path", "file", "dry-run", "format"]);
  });

  it("on an app without the API the plugin loads and nothing is bound", async () => {
    const v = vault();
    const plugin = new EpubExporterPlugin(v.app as never, MANIFEST as never);
    (plugin as unknown as { registerCliHandler: unknown }).registerCliHandler = undefined;
    await plugin.onload();
    expect((plugin as unknown as Plugin).cliHandlers).toEqual({});
    expect((plugin as unknown as Plugin).commands.map((c) => c.id)).toContain("export-epub");
  });

  it("status shows the settings, the place export writes to, and writes nothing", async () => {
    const { mock, writes, saved } = await load({ outputDestination: "customFolder", customFolder: "books", openSidebarOnStartup: false });
    const env = await json(mock, "status");
    expect(validateCliStatus(env)).toEqual([]);
    expect(env.data.state).toMatchObject({ output_destination: "custom-folder", output_folder: "books", default_language: "en", open_sidebar_on_startup: false });
    const exportAction = env.data.actions.find((a: Answer) => a.name === "epub-exporter:export");
    expect(exportAction.writes_to.state).toBe("output_destination");
    expect(exportAction.confirm).toBeUndefined();
    expect(await text(mock, "status")).toContain("state output_destination: custom-folder");
    expect(writes).toEqual([]);
    expect(saved).not.toHaveBeenCalled();
  });

  it("status stays valid with an over-long folder setting", async () => {
    const { mock } = await load({ customFolder: "f".repeat(400), workDir: "w\nx" });
    expect(validateCliStatus(await json(mock, "status"))).toEqual([]);
  });

  it("names every destination the settings know", () => {
    const of = (outputDestination: string) => cliState(coerceSettings({ outputDestination })).output_destination;
    expect(["besideNote", "attachmentFolder", "customFolder", "share"].map(of)).toEqual(["beside-note", "attachment-folder", "custom-folder", "share"]);
  });
});

describe("cli: chapters", () => {
  it("lists what an export of a book note would hold: its prose, the embeds in order, without the excluded one", async () => {
    const { mock, writes } = await load();
    const env = await json(mock, "chapters", { path: "shelf/Garden.md" });
    expect(env).toMatchObject({ ok: true, effect: "none", paths: [] });
    expect(env.data).toMatchObject({ kind: "book", title: "Garden Book", active_note: false, missing: ["Nowhere"] });
    expect(env.data.chapters).toEqual([
      { title: "Garden", source: "shelf/Garden.md" },
      { title: "About seeds", source: "shelf/parts/Seeds.md" },
    ]);
    expect(await text(mock, "chapters", { path: "shelf/Garden.md" })).toBe(
      'shelf/Garden.md would export as "Garden Book" with 2 chapters.\n1. Garden (shelf/Garden.md)\n2. About seeds (shelf/parts/Seeds.md)\nmissing: Nowhere');
    expect(writes).toEqual([]);
    expect(drawing.drawn).toBe(0);
  });

  it("a plain note is one chapter; file= resolves a name", async () => {
    const { mock } = await load();
    const env = await json(mock, "chapters", { file: "Loose" });
    expect(env.data.chapters).toEqual([{ title: "Loose", source: "Loose.md" }]);
    expect(env.data.kind).toBe("note");
  });

  it("without a target it answers about the active note and says so", async () => {
    const { mock, app, entries } = await load();
    app.workspace.getActiveFile.mockReturnValue(entries.get("Loose.md"));
    const env = await json(mock, "chapters");
    expect(env.data.active_note).toBe(true);
    expect(await text(mock, "chapters")).toMatch(/^The active note Loose\.md would export/);
  });

  it("without a target and without an active note it is refused", async () => {
    const { mock, app, entries } = await load();
    expect((await json(mock, "chapters")).error.code).toBe("refused");
    app.workspace.getActiveFile.mockReturnValue(entries.get("shelf/pic.png"));
    expect((await json(mock, "chapters")).error.code).toBe("refused");
  });

  it("a folder is listed as the export reads it, from the working copy while that is on and there", async () => {
    const { mock, fileAt } = await load({ workDir: "bench", useWorkCopy: true });
    const original = await json(mock, "chapters", { folder: "trail" });
    expect(original.data).toMatchObject({ source_path: "trail", from_work_copy: false, kind: "folder", title: "trail" });
    expect(original.data.chapters.map((c: Answer) => c.title)).toEqual(["First stop", "two"]);
    fileAt("bench/trail/copied.md", "copy");
    const copied = await json(mock, "chapters", { folder: "trail" });
    expect(copied.data).toMatchObject({ source_path: "bench/trail", from_work_copy: true });
    expect(copied.data.chapters).toEqual([{ title: "copied", source: "bench/trail/copied.md" }]);
    expect(await text(mock, "chapters", { folder: "trail" })).toContain("folder trail (read from its working copy bench/trail)");
  });

  it("answers usage and not-found for what it cannot be pointed at", async () => {
    const { mock } = await load();
    expect((await json(mock, "chapters", { path: "shelf/pic.png" })).error.code).toBe("usage");
    expect((await json(mock, "chapters", { folder: "/" })).error).toMatchObject({
      code: "usage", message: "the root folder is the whole vault, and this action does not take the whole vault",
    });
    expect((await json(mock, "chapters", { path: "gone.md" })).error.code).toBe("not-found");
    expect((await json(mock, "chapters", { folder: "gone" })).error.code).toBe("not-found");
    expect((await json(mock, "chapters", { color: "red" })).error.code).toBe("usage");
  });
});

describe("cli: export", () => {
  const places: Array<[string, Record<string, unknown>, Record<string, string>, string]> = [
    ["beside the note", {}, { path: "shelf/Garden.md" }, "shelf/Garden Book.epub"],
    ["beside the folder", {}, { folder: "shelf/parts" }, "shelf/parts.epub"],
    ["in the custom folder, which is made", { outputDestination: "customFolder", customFolder: "out/books" }, { path: "Loose.md" }, "out/books/Loose.epub"],
  ];

  it.each(places)("dry run and run name the same path: %s", async (_name, settings, params, expected) => {
    const v = await load(settings);
    const dry = await json(v.mock, "export", { ...params, "dry-run": "true" });
    expect(dry).toMatchObject({ ok: true, effect: "none", dry_run: true, paths: [], planned: { effect: "created", paths: [expected] } });
    expect(v.writes).toEqual([]);
    expect(v.saved).not.toHaveBeenCalled();
    expect(drawing.drawn).toBe(0);
    const real = await json(v.mock, "export", params);
    expect(real).toMatchObject({ ok: true, effect: "created", paths: [expected] });
    // The one file written is the one reported; nothing in the vault was touched besides.
    expect(v.writes.filter((w) => w.startsWith("writeBinary"))).toEqual([`writeBinary ${expected}`]);
    expect(v.writes.filter((w) => !/^(writeBinary|mkdir) /.test(w))).toEqual([]);
  });

  // The attachment folder: the dry run asks the kit's `peekAttachmentPath`, the run asks Obsidian (here the double above, which
  // creates a missing folder as the app does). `taken` is a file that already has the name.
  const attachments: Array<[string, string, Record<string, string>, { folder?: string; taken?: string }, string]> = [
    ["a fixed folder that is missing", "files", { path: "Loose.md" }, {}, "files/Loose.epub"],
    ["a fixed folder that is there", "files", { path: "Loose.md" }, { folder: "files" }, "files/Loose.epub"],
    ["a folder that is there, the name taken", "files", { path: "Loose.md" }, { folder: "files", taken: "files/Loose.epub" }, "files/Loose 1.epub"],
    ["a folder below the note that is missing", "./media", { path: "shelf/Garden.md" }, {}, "shelf/media/Garden Book.epub"],
    ["a folder below the note that is there", "./media", { path: "shelf/Garden.md" }, { folder: "shelf/media" }, "shelf/media/Garden Book.epub"],
    ["the folder of the note", "./", { path: "shelf/Garden.md" }, {}, "shelf/Garden Book.epub"],
    ["the vault root", "/", { path: "shelf/Garden.md" }, {}, "Garden Book.epub"],
    ["a relative folder for a folder export, from the root", "./media", { folder: "trail" }, {}, "media/trail.epub"],
  ];

  it.each(attachments)("attachment folder, %s: the dry run plans the path of the run and creates nothing", async (_name, setting, params, there, expected) => {
    const v = await load({ outputDestination: "attachmentFolder" });
    v.config.attachmentFolderPath = setting;
    if (there.folder) v.folderAt(there.folder);
    if (there.taken) v.fileAt(there.taken, "old");
    const dry = await json(v.mock, "export", { ...params, "dry-run": "true" });
    expect(dry.planned).toEqual({ effect: "created", paths: [expected] });
    expect(v.app.vault.createFolder).not.toHaveBeenCalled();
    expect(v.writes).toEqual([]);
    const real = await json(v.mock, "export", params);
    expect(real).toMatchObject({ effect: "created", paths: [expected] });
    expect(v.writes.filter((w) => w.startsWith("writeBinary"))).toEqual([`writeBinary ${expected}`]);
  });

  it("the run lets Obsidian create a missing attachment folder", async () => {
    const v = await load({ outputDestination: "attachmentFolder" });
    v.config.attachmentFolderPath = "files";
    await json(v.mock, "export", { path: "Loose.md" });
    expect(v.app.vault.createFolder).toHaveBeenCalledWith("files");
    expect(v.writes).toEqual(["folder files", "writeBinary files/Loose.epub"]);
  });

  it("a dry run is refused with the reason when the attachment path cannot be told without creating the folder", async () => {
    const unreadable = await load({ outputDestination: "attachmentFolder" });
    unreadable.config.attachmentFolderPath = undefined;
    // a title Obsidian would rewrite, for a folder that is missing
    const rewritten = await load({ outputDestination: "attachmentFolder" },
      { "Odd.md": { body: "x", frontmatter: { epub: false, title: "Part #1" } } });
    rewritten.config.attachmentFolderPath = "files";
    for (const [v, path] of [[unreadable, "Loose.md"], [rewritten, "Odd.md"]] as const) {
      const dry = await json(v.mock, "export", { path, "dry-run": "true" });
      expect(dry.error.code).toBe("refused");
      expect(dry.error.message).toContain("cannot be told without Obsidian creating it");
      expect(v.askedAttachment).not.toHaveBeenCalled();
      expect(v.app.vault.createFolder).not.toHaveBeenCalled();
      expect(v.writes).toEqual([]);
    }
  });

  it("says that a file of that name was replaced: effect changed", async () => {
    const v = await load();
    await json(v.mock, "export", { path: "Loose.md" });
    const dry = await json(v.mock, "export", { path: "Loose.md", "dry-run": "true" });
    expect(dry.planned).toEqual({ effect: "changed", paths: ["Loose.epub"] });
    const again = await json(v.mock, "export", { path: "Loose.md" });
    expect(again).toMatchObject({ effect: "changed", paths: ["Loose.epub"] });
    expect(await text(v.mock, "export", { path: "Loose.md" })).toBe("Exported Loose.md to Loose.epub (1 chapter, replacing the file there).");
  });

  it("answers with chapters, missing embeds, findings and simplified elements, and shows no notice", async () => {
    const { Notice } = await import("../vendor/kit/obsidian-mock");
    Notice.instances.length = 0;
    const v = await load();
    drawing.findings = [{ kind: "render-timeout", ms: 10000 }];
    const env = await json(v.mock, "export", { path: "shelf/Garden.md" });
    expect(env.data).toMatchObject({ title: "Garden Book", chapter_count: 2, missing: ["Nowhere"], source_path: "shelf/Garden.md" });
    expect(env.data.findings.map((f: Answer) => [f.note, f.kind])).toEqual([["shelf/Garden.md", "render-timeout"], ["shelf/parts/Seeds.md", "render-timeout"]]);
    expect(env.data.simplified).toEqual({ count: 0, kinds: {} });
    expect(Notice.instances).toEqual([]);
    const lines = (await text(v.mock, "export", { path: "shelf/Garden.md", "dry-run": "true" })).split("\n");
    expect(lines).toEqual(["(dry run, nothing written) Would export shelf/Garden.md to shelf/Garden Book.epub (2 chapters, replacing the file there).", "missing: Nowhere"]);
  });

  it("a folder export reads the working copy, writes beside it, and does not create or change the copy", async () => {
    const v = await load({ workDir: "bench", useWorkCopy: true });
    // switch on, no copy yet: the original is read and nothing is copied
    const first = await json(v.mock, "export", { folder: "trail" });
    expect(first.paths).toEqual(["trail.epub"]);
    expect(v.writes).toEqual(["writeBinary trail.epub"]);
    v.fileAt("bench/trail/copied.md", "copy");
    v.writes.length = 0;
    const dry = await json(v.mock, "export", { folder: "trail", "dry-run": "true" });
    expect(dry.planned.paths).toEqual(["bench/trail.epub"]);
    const second = await json(v.mock, "export", { folder: "trail" });
    expect(second).toMatchObject({ paths: ["bench/trail.epub"], data: { from_work_copy: true, source_path: "bench/trail" } });
    expect(v.writes).toEqual(["writeBinary bench/trail.epub"]);
  });

  for (const dryRun of [false, true]) {
    const params = (p: Record<string, string>): Record<string, string> => (dryRun ? { ...p, "dry-run": "true" } : p);
    const mode = dryRun ? "dry run" : "run";

    it(`${mode}: the share destination is refused, nothing is written and nothing asked`, async () => {
      const v = await load({ outputDestination: "share" });
      const env = await json(v.mock, "export", params({ path: "Loose.md" }));
      expect(env.error.code).toBe("refused");
      expect(env.error.hint).toContain("Output destination");
      expect(env.effect).toBeUndefined();
      expect(v.writes).toEqual([]);
      expect(drawing.drawn).toBe(0);
    });

    it(`${mode}: a hidden window is refused before anything is drawn or written`, async () => {
      const v = await load();
      hide();
      const env = await json(v.mock, "export", params({ path: "Loose.md" }));
      expect(env.error).toMatchObject({ code: "refused" });
      expect(env.error.message).toContain("hidden");
      expect(v.writes).toEqual([]);
      expect(drawing.drawn).toBe(0);
    });

    it(`${mode}: a book without chapters is refused with the reason`, async () => {
      const v = await load();
      expect((await json(v.mock, "export", params({ path: "Hollow.md" }))).error).toMatchObject({ code: "refused", message: "Hollow.md has no chapters to export" });
      v.folderAt("void");
      expect((await json(v.mock, "export", params({ folder: "void" }))).error.message).toBe("folder void has no chapters to export");
      expect(v.writes).toEqual([]);
    });
  }

  it("a window hidden while the chapters are drawn: refused, nothing written", async () => {
    const v = await load();
    drawing.findings = [{ kind: "window-hidden" }];
    const env = await json(v.mock, "export", { path: "Loose.md" });
    expect(env.error.code).toBe("refused");
    expect(v.writes).toEqual([]);
  });

  it("a destination changed while the chapters are drawn does not redirect the run", async () => {
    const v = await load();
    drawing.during = () => { v.plugin.settings.outputDestination = "share"; };
    expect((await json(v.mock, "export", { path: "Loose.md" })).paths).toEqual(["Loose.epub"]);
    expect(v.writes).toEqual(["writeBinary Loose.epub"]);
  });

  it("needs exactly one target, and refuses what it cannot take", async () => {
    const v = await load();
    expect((await json(v.mock, "export")).error.code).toBe("usage");
    expect((await json(v.mock, "export", { path: "Loose.md", folder: "trail" })).error.code).toBe("usage");
    expect((await json(v.mock, "export", { path: "shelf/pic.png" })).error.code).toBe("usage");
    expect((await json(v.mock, "export", { folder: "/" })).error).toMatchObject({
      code: "usage", message: "the root folder is the whole vault, and this action does not take the whole vault",
    });
    expect((await json(v.mock, "export", { path: "gone.md" })).error.code).toBe("not-found");
    expect((await json(v.mock, "export", { path: "Loose.md", overwrite: "true" })).error.code).toBe("usage");
    expect(await text(v.mock, "export", { file: "Twin" })).toMatch(/^Error: .*fits 2 files.*\(usage\)/);
    expect(v.writes).toEqual([]);
  });

  it("a failed write answers failed with effect unknown", async () => {
    const v = await load();
    v.app.vault.adapter.writeBinary.mockImplementation(async () => { throw new Error("disk full"); });
    const env = await json(v.mock, "export", { path: "Loose.md" });
    expect(env).toMatchObject({ ok: false, effect: "unknown", error: { code: "failed", message: "disk full" } });
  });
});

describe("cli: insert-frontmatter", () => {
  it("dry run writes nothing; the run changes the one note it was given", async () => {
    const v = await load();
    const before = new Map(v.text);
    const dry = await json(v.mock, "insert-frontmatter", { path: "Loose.md", "dry-run": "true" });
    expect(dry).toMatchObject({ effect: "none", planned: { effect: "changed", paths: ["Loose.md"] } });
    expect(v.writes).toEqual([]);
    expect(v.text).toEqual(before);
    expect(v.saved).not.toHaveBeenCalled();
    const real = await json(v.mock, "insert-frontmatter", { path: "Loose.md" });
    expect(real).toMatchObject({ effect: "changed", paths: ["Loose.md"] });
    expect(v.writes).toEqual(["process Loose.md"]);
    expect(v.text.get("Loose.md")).toMatch(/^---\nepub: true\n[\s\S]*---\njust a note$/);
    for (const [path, content] of before) if (path !== "Loose.md") expect(v.text.get(path)).toBe(content);
  });

  it("nothing to add is unchanged and the note is not opened for writing", async () => {
    const v = await load();
    await json(v.mock, "insert-frontmatter", { path: "Loose.md" });
    v.writes.length = 0;
    expect(await json(v.mock, "insert-frontmatter", { path: "Loose.md" })).toMatchObject({ effect: "unchanged", paths: [] });
    expect((await json(v.mock, "insert-frontmatter", { path: "Loose.md", "dry-run": "true" })).planned).toEqual({ effect: "unchanged", paths: [] });
    expect(await text(v.mock, "insert-frontmatter", { file: "Loose" })).toBe("Loose.md already has every book field.");
    expect(v.writes).toEqual([]);
  });

  it("a block that cannot be read is refused with the reason, and nothing is written", async () => {
    const v = await load();
    v.text.set("Loose.md", "---\nfoo: 1\nstray line of prose\n---\nbody");
    for (const params of [{ path: "Loose.md" }, { path: "Loose.md", "dry-run": "true" }] as Record<string, string>[]) {
      const env = await json(v.mock, "insert-frontmatter", params);
      expect(env.error.code).toBe("refused");
      expect(env.error.message).toContain("(unparseable)");
      expect(env.effect).toBeUndefined();
    }
    expect(v.writes).toEqual([]);
  });

  it("answers usage, not-found and an ambiguous name without writing", async () => {
    const v = await load();
    expect((await json(v.mock, "insert-frontmatter")).error.code).toBe("usage");
    expect((await json(v.mock, "insert-frontmatter", { folder: "trail" })).error.code).toBe("usage");
    expect((await json(v.mock, "insert-frontmatter", { path: "shelf/pic.png" })).error.code).toBe("usage");
    expect((await json(v.mock, "insert-frontmatter", { path: "gone.md" })).error.code).toBe("not-found");
    expect((await json(v.mock, "insert-frontmatter", { file: "Twin" })).error.code).toBe("usage");
    expect(v.writes).toEqual([]);
  });
});
