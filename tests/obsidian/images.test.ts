// @vitest-environment jsdom
// Pictures on their way into the book: which vault file a source means, which bytes count as a picture, and what the kit's freeze
// step hands to the converter.
import { describe, expect, it } from "vitest";
import type { App } from "obsidian";
import { TFile } from "../mocks/obsidian";
import { createAssemblerDeps } from "../../src/obsidian/deps";
import { assembleBook, type AssemblerDeps, type ImageSource, type NoteData } from "../../src/obsidian/book-assembler";

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const PNG_URL = "data:image/png;base64,iVBORw0KGgo=";
const opts = { defaultLanguage: "en", rng: () => 0.5 };

/** Two pictures named alike in different folders; Obsidian's reading of the bare name is the first one. */
function app(): App {
  const file = (path: string) => Object.assign(new TFile(), { path, name: path.slice(path.lastIndexOf("/") + 1), basename: "pic", extension: "png" });
  const files = [file("a/pic.png"), file("b/pic.png")];
  return {
    vault: {
      getFiles: () => files,
      getAbstractFileByPath: (p: string) => files.find((f) => f.path === p) ?? null,
      getResourcePath: (f: TFile) => `app://abc/Vault/${f.path}?1700000000`,
      readBinary: async (f: TFile) => new TextEncoder().encode(f.path).buffer,
    },
    metadataCache: { getFirstLinkpathDest: (link: string) => files.find((f) => f.path === link || (f as unknown as { name: string }).name === link) ?? null },
  } as unknown as App;
}

const read = async (src: string): Promise<string | null> => {
  const got = await createAssemblerDeps(app()).readImage(src, "note.md");
  return got ? got.path : null;
};

describe("readImage: which file a picture source means", () => {
  it("takes the file whose resource URL is in the page, not the first one that carries the name", async () => {
    expect(await read("app://abc/Vault/b/pic.png?1699999999")).toBe("b/pic.png");
    expect(await read("app://abc/Vault/a/pic.png?1700000000")).toBe("a/pic.png");
  });

  it("falls back to Obsidian's reading of the name for a resource URL no file claims", async () => {
    expect(await read("app://abc/elsewhere/pic.png")).toBe("a/pic.png");
  });

  it("never turns a remote address into the local file of the same name", async () => {
    expect(await read("https://example.org/pic.png")).toBeNull();
  });

  it("reads a cover written as wikilink, with alias, or percent encoded", async () => {
    expect(await read("[[b/pic.png|Cover]]")).toBe("b/pic.png");
    expect(await read("./b/pic.png")).toBe("b/pic.png");
    expect(await read("b%2Fpic.png")).toBe("b/pic.png");
  });

  it("decodes a picture that is part of the page and refuses a data URL it cannot read", async () => {
    const got = await createAssemblerDeps(app()).readImage(PNG_URL, "note.md");
    expect(Array.from(got?.data ?? [])).toEqual(PNG);
    expect(got?.mediaType).toBe("image/png");
    expect(await read("data:image/svg+xml,<svg/>")).toBeNull();
  });
});

function withImages(body: string, images: Record<string, ImageSource>): AssemblerDeps {
  const note: NoteData = { path: "n.md", basename: "n", frontmatter: {}, body };
  return {
    async renderMarkdown(markdown, _sourcePath, use) {
      const root = document.createElement("div");
      root.innerHTML = markdown;
      return use({ root, codes: [], findings: [] });
    },
    readNote: async () => note,
    resolveNotePath: () => null,
    readImage: async (src) => images[src] ?? null,
    listFolderNotes: async () => [],
  };
}

describe("pictures in the book", () => {
  it("packs equal content once, types it by its bytes and leaves out what no reader has to understand", async () => {
    const images = {
      one: { data: Uint8Array.from(PNG), path: "x/one.png" },
      same: { data: Uint8Array.from(PNG), path: "y/same.png" },
      jpeg: { data: Uint8Array.from(JPEG), path: "photo.png" },
      svg: { data: new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>"), path: "d.svg" },
      text: { data: new TextEncoder().encode("hello"), path: "t.txt" },
    };
    const body = Object.keys(images).map((k) => `<p><img src="${k}"></p>`).join("");
    const { book, simplifiedKinds } = await assembleBook(withImages(body, images), { kind: "note", path: "n.md" }, opts);
    expect(book.images.map((i) => i.mediaType).sort()).toEqual(["image/jpeg", "image/png", "image/svg+xml"]);
    expect(book.images.every((i) => /^media\/[0-9a-f]{20}\.(png|jpg|svg)$/.test(i.href))).toBe(true);
    expect(new Set(book.images.map((i) => i.id)).size).toBe(3);
    expect(simplifiedKinds).toEqual({ image: 1 });
  });
});

describe("freeze before the conversion", () => {
  // The renderer stand-in draws a canvas (a chart) and a note embed inside a paragraph, as Obsidian does.
  function render(canvasUrl: string) {
    let now = 0; // the kit waits for the page to settle; its clock has to move, or it waits for ever
    const doc = {
      body: {
        createDiv: (o: { cls: string }) => {
          const d = document.createElement("div") as HTMLDivElement & { setCssProps: () => void };
          d.className = o.cls;
          d.setCssProps = () => {};
          document.body.appendChild(d);
          return d;
        },
      },
    } as unknown as Document;
    return createAssemblerDeps(app(), {
      doc,
      ports: {
        clock: { now: () => now, setTimeout: () => 0, clearTimeout: () => {} },
        sleep: async (ms) => { now += ms; },
        visibility: () => "visible",
        observe: () => () => {},
        createComponent: () => ({ unload() {} }),
        render: async (_md, host) => {
          const canvas = document.createElement("canvas");
          canvas.toDataURL = () => canvasUrl;
          host.appendChild(canvas);
        },
      },
    }, { createEl: (tag) => (tag === "canvas" ? Object.assign(document.createElement("canvas"), { toDataURL: () => "data:image/png;base64,AAAA" }) : document.createElement(tag)) });
  }

  async function assemble(canvasUrl: string) {
    const deps = render(canvasUrl);
    const note: NoteData = { path: "n.md", basename: "n", frontmatter: {}, body: "x" };
    return assembleBook({ ...deps, readNote: async () => note }, { kind: "note", path: "n.md" }, opts);
  }

  it("a canvas becomes a picture in the book", async () => {
    const { book, simplifiedCount } = await assemble(PNG_URL);
    expect(book.images).toHaveLength(1);
    expect(book.chapters[0].xhtml).toContain(`<img src="${book.images[0].href}"`);
    expect(simplifiedCount).toBe(0);
  });

  it("a canvas that gives no picture counts as a simplified element", async () => {
    const { book, simplifiedKinds } = await assemble("data:,");
    expect(book.images).toHaveLength(0);
    expect(simplifiedKinds).toEqual({ canvas: 1 });
  });
});
