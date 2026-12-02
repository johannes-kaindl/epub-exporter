// What the consolidation finds in a book note: pictures and the cover, named in any of the ways Obsidian writes a link.
import { describe, expect, it } from "vitest";
import type { App } from "obsidian";
import { TFile } from "../mocks/obsidian";
import { gatherConsolidateInput } from "../../src/obsidian/consolidate";

function world(bookText: string, frontmatter: Record<string, unknown>, notes: Record<string, string>) {
  const file = (path: string) => {
    const name = path.slice(path.lastIndexOf("/") + 1);
    return Object.assign(new TFile(), { path, name, basename: name.replace(/\.[^.]+$/, ""), extension: name.slice(name.lastIndexOf(".") + 1), parent: null });
  };
  const files = [file("Book.md"), file("my pic.png"), file("cover art.png"), ...Object.keys(notes).map(file)];
  const find = (link: string) => files.find((f) => f.path === link || f.path === `${link}.md` || f.name === link) ?? null;
  const app = {
    vault: {
      read: async (f: TFile) => (f.path === "Book.md" ? bookText : notes[f.path] ?? ""),
      getFiles: () => files,
      getAbstractFileByPath: find,
      getFileByPath: find,
    },
    metadataCache: {
      getFirstLinkpathDest: find,
      getFileCache: (f: TFile) => ({ frontmatter: f.path === "Book.md" ? frontmatter : {} }),
    },
  } as unknown as App;
  return gatherConsolidateInput(app, files[0] as never, "full", "en");
}

describe("gatherConsolidateInput: pictures and cover", () => {
  it("finds a percent-encoded Markdown picture and leaves a remote one alone", async () => {
    const got = await world("---\nepub: true\n---\n![[One]]\n", { epub: true }, { "One.md": "![a](my%20pic.png)\n\n![b](https://example.org/cover%20art.png)\n" });
    expect(got.input.chapters[0]?.imageRefs.map((r) => r.resolvedPath)).toEqual(["my pic.png", null]);
  });

  it.each(["[[cover art.png|Cover]]", "![[cover art.png]]", "![c](cover%20art.png)", "cover art.png"])("resolves the cover written as %s", async (cover) => {
    const got = await world("---\nepub: true\n---\n", { epub: true, cover }, {});
    expect(got.input.coverPath).toBe("cover art.png");
  });
});
