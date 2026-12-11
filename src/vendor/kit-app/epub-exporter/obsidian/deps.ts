// vendored from obsidian-kit@0.149.0, src/apps/epub-exporter/obsidian/deps.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, TFile, TFolder } from "obsidian";
import { withRenderedNote, type RenderNoteOptions } from "../../../kit-obsidian/render-note";
import { AssemblerDeps, ImageSource, NoteData } from "./book-assembler";
import { resolveLinkTarget } from "../../../kit-obsidian/resolve-link";
import { dataUrlToBytes } from "../../../kit/data-url";
import { freezeRenderedDom, type ExportFreezePorts } from "../../../kit/export-freeze";
import { extractCodeBlocks, parseCodePlaceholder, type ExtractedCode } from "../core/code-blocks";
import { mermaidPng } from "./mermaid-png";
import { stripFrontmatter } from "../core/frontmatter";

/** Overrides for the kit renderer — tests pass a fake document and ports; the plugin passes nothing. */
export type RenderOverrides = Partial<Pick<RenderNoteOptions, "doc" | "ports" | "cacheTimeoutMs" | "settle">>;

/** The bytes of a base64 `data:` picture; `null` for any other form. */
function inlineImage(src: string): ImageSource | null {
  const mediaType = src.slice("data:".length, src.search(/[;,]/)).toLowerCase();
  try {
    return { data: dataUrlToBytes(src), path: "inline", mediaType };
  } catch {
    return null;
  }
}

/** The element factory of `freezeRenderedDom` (Obsidian's global `createEl`); a test passes its own. */
const FREEZE_PORTS: ExportFreezePorts = { createEl: (tag) => createEl(tag) };

/** The pictures of the Mermaid blocks among `codes`, by their index; `null` for one that could not be drawn. */
async function drawDiagrams(codes: readonly ExtractedCode[], draw: DiagramPort): Promise<Map<number, string | null>> {
  const pictures = new Map<number, string | null>();
  for (const [i, code] of codes.entries()) {
    if (code.lang?.toLowerCase() === "mermaid") pictures.set(i, await draw(code.text));
  }
  return pictures;
}

/** Puts each picture where its block stood: the placeholder paragraph becomes the paragraph of an image. A block without a picture
 *  keeps its placeholder and comes back as code. */
function placeDiagrams(root: HTMLElement, pictures: ReadonlyMap<number, string | null>, ports: ExportFreezePorts): void {
  if (pictures.size === 0) return;
  for (const p of Array.from(root.querySelectorAll("p"))) {
    const index = parseCodePlaceholder((p.textContent ?? "").trim());
    const picture = index === null ? null : pictures.get(index);
    if (!picture) continue;
    const img = ports.createEl("img");
    img.setAttribute("src", picture);
    img.setAttribute("alt", "Diagram");
    p.textContent = "";
    p.appendChild(img);
  }
}

/** Draws a Mermaid source as a `data:` picture; a test passes its own. */
export type DiagramPort = (source: string) => Promise<string | null>;

export function createAssemblerDeps(
  app: App, renderOverrides: RenderOverrides = {}, freezePorts: ExportFreezePorts = FREEZE_PORTS, diagram: DiagramPort = mermaidPng,
): AssemblerDeps {
  return {
    async renderMarkdown(markdown, sourcePath, use) {
      // Pull fenced code out BEFORE rendering (other plugins' post-processors would
      // replace the <pre> with unrecoverable widget DOM); re-injected after dom-to-xhtml.
      const { markdown: stripped, codes } = extractCodeBlocks(markdown);
      // Mermaid is the exception: it goes into the book as a picture.
      const pictures = await drawDiagrams(codes, diagram);
      // Kit renderer: host attached to the document (Mermaid and callout icons draw), deadline, settle rule,
      // and a wait for the metadata cache of section embeds (`![[X#Heading]]` right after X was created or changed).
      return withRenderedNote({ app, markdown: stripped, sourcePath, ...renderOverrides }, ({ root, findings }) => {
        // Freeze for a static page: a canvas becomes a picture, controls fall, note embeds become blocks the reader accepts.
        const frozen = freezeRenderedDom(root, freezePorts);
        const dropped = frozen.findings.filter((f) => f.kind === "canvas-failed").map(() => "canvas");
        for (const picture of pictures.values()) if (picture === null) dropped.push("mermaid");
        placeDiagrams(root, pictures, freezePorts);
        return use({ root, codes, findings, dropped });
      });
    },

    async readNote(path) {
      const file = app.vault.getFileByPath(path);
      if (!file || file.extension !== "md") return null;
      const content = await app.vault.cachedRead(file);
      const frontmatter = (app.metadataCache.getFileCache(file)?.frontmatter ?? {}) as Record<string, unknown>;
      const note: NoteData = {
        path: file.path,
        basename: file.basename,
        frontmatter,
        body: stripFrontmatter(content),
      };
      return note;
    },

    resolveNotePath(target, sourcePath) {
      const hit = resolveLinkTarget(app, target, sourcePath);
      return hit.ok ? hit.file.path : null;
    },

    async readImage(src, sourcePath): Promise<ImageSource | null> {
      // A picture drawn into the page itself (a frozen canvas, an inline data URL) carries its bytes.
      if (/^data:image\//i.test(src)) return inlineImage(src);
      // The renderer's resource URL, a wikilink or Markdown link from the front matter, or a bare path. A remote address and a
      // resource URL no vault file claims are not vault files (`resolveLinkTarget` answers "external"), so neither turns into a
      // local namesake.
      const hit = resolveLinkTarget(app, src, sourcePath, { exactPath: true });
      const file = hit.ok ? hit.file : null;
      if (!file) return null;
      return { data: new Uint8Array(await app.vault.readBinary(file)), path: file.path };
    },

    listFolderNotes(folderPath) {
      const folder = app.vault.getFolderByPath(folderPath);
      if (!folder) return Promise.resolve([]);
      const paths: string[] = [];
      const walk = (dir: TFolder): void => {
        for (const child of dir.children) {
          if (child instanceof TFolder) walk(child);
          else if (child instanceof TFile && child.extension === "md") paths.push(child.path);
        }
      };
      walk(folder);
      return Promise.resolve(paths);
    },
  };
}
