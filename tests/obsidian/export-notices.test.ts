// The notices of an export from the app, in their order. Written against `exportSource()` BEFORE its core moved into
// `src/obsidian/export.ts` (2026-12-04): the surface must say the same things after the move.
// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { App } from "obsidian";
import type { AssemblerDeps, NoteData } from "../../src/obsidian/book-assembler";

const fake = vi.hoisted(() => ({ deps: null as unknown }));
vi.mock("../../src/obsidian/deps", () => ({ createAssemblerDeps: () => fake.deps }));

import { Notice, TFile } from "../mocks/obsidian";
import EpubExporterPlugin from "../../src/main";
import { setLang, t } from "../../src/vendor/kit/i18n";

interface Scene {
  notes: Record<string, NoteData>;
  findings?: Array<{ kind: string; ms?: number; target?: string }>;
  dropped?: string[];
  settings?: Record<string, unknown>;
  failWrite?: boolean;
  visibility?: string;
}

const note = (path: string, body: string, frontmatter: Record<string, unknown> = {}): NoteData => ({
  path, basename: path.replace(/\.md$/, "").split("/").pop()!, frontmatter, body,
});

async function run(scene: Scene) {
  const written: string[] = [];
  const deps: AssemblerDeps = {
    async renderMarkdown(markdown, _sourcePath, use) {
      const root = document.createElement("div");
      const findings = (scene.findings ?? []) as never[];
      if (!findings.some((f) => (f as { kind: string }).kind === "window-hidden")) root.innerHTML = markdown;
      return use({ root, codes: [], findings, dropped: scene.dropped });
    },
    async readNote(path) { return scene.notes[path] ?? null; },
    resolveNotePath(target) { return scene.notes[`${target}.md`] ? `${target}.md` : null; },
    async readImage() { return null; },
    async listFolderNotes() { return []; },
  };
  fake.deps = deps;
  (globalThis as unknown as { activeDocument: unknown }).activeDocument = { visibilityState: scene.visibility ?? "visible" };
  const app = {
    vault: {
      getFileByPath: (p: string) => (scene.notes[p] ? Object.assign(new TFile(), { path: p, parent: { path: "/" } }) : null),
      adapter: {
        exists: async () => false,
        mkdir: async () => {},
        writeBinary: async (p: string) => { if (scene.failWrite) throw new Error("disk full"); written.push(p); },
      },
      on: () => ({}),
    },
    workspace: { on: () => ({}), onLayoutReady: () => {}, getLeavesOfType: () => [] },
  };
  const plugin = new EpubExporterPlugin(app as unknown as App, {} as never);
  (plugin as unknown as { data: unknown }).data = scene.settings ?? { defaultLanguage: "en" };
  await plugin.onload();
  Notice.shown.length = 0;
  await (plugin as unknown as { exportSource(s: unknown): Promise<void> }).exportSource({ kind: "note", path: "Book.md" });
  return { written, shown: [...Notice.shown] };
}

const book = (spine: string, extra: Record<string, NoteData> = {}) => ({
  "Book.md": note("Book.md", spine, { epub: true, title: "My Book" }),
  ...extra,
});

beforeEach(() => {
  setLang("en");
  vi.spyOn(console, "error").mockImplementation(() => undefined);
  vi.spyOn(console, "warn").mockImplementation(() => undefined);
  vi.spyOn(console, "debug").mockImplementation(() => undefined);
});

describe("export from the app: what is said", () => {
  it("says where the book was saved, and nothing else when nothing was lost", async () => {
    const { written, shown } = await run({ notes: book("![[A]]", { "A.md": note("A.md", "<p>a</p>") }) });
    expect(written).toEqual(["My Book.epub"]);
    expect(shown).toEqual([t("notice.saved", "My Book.epub")]);
  });

  it("then names broken embeds, render findings and simplified elements, in this order", async () => {
    const { shown } = await run({
      notes: book("![[A]]\n![[Gone]]", { "A.md": note("A.md", "<p>a</p>") }),
      findings: [{ kind: "render-timeout", ms: 10000 }],
      dropped: ["canvas", "canvas"],
    });
    expect(shown).toHaveLength(4);
    expect(shown[0]).toBe(t("notice.saved", "My Book.epub"));
    expect(shown[1]).toBe(t("notice.brokenEmbed", 1));
    expect(shown[2]?.startsWith("A.md: ")).toBe(true);
    expect(shown[3]).toBe(t("notice.simplified", 2, "canvas 2"));
  });

  it("a hidden window: only that notice, nothing written", async () => {
    const { written, shown } = await run({
      notes: book("![[A]]\n![[Gone]]", { "A.md": note("A.md", "<p>a</p>") }),
      findings: [{ kind: "window-hidden" }],
      visibility: "hidden",
    });
    expect(written).toEqual([]);
    expect(shown).toEqual([t("notice.renderHidden")]);
  });

  it("no chapters: only that notice, nothing written, also in a hidden window", async () => {
    for (const visibility of ["visible", "hidden"]) {
      const { written, shown } = await run({ notes: book("![[Gone]]"), visibility });
      expect(written).toEqual([]);
      expect(shown).toEqual([t("notice.noChapters")]);
    }
  });

  it("a failed write says the export failed", async () => {
    const { shown } = await run({ notes: book("![[A]]", { "A.md": note("A.md", "<p>a</p>") }), failWrite: true });
    expect(shown).toEqual([t("notice.exportFailed")]);
  });
});
