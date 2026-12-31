// vendored from obsidian-kit@0.174.0, src/apps/epub-exporter/obsidian/deps.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, TFile, TFolder } from "obsidian";
import { withRenderedNote, type RenderNoteOptions } from "../../../kit-obsidian/render-note";
import { AssemblerDeps, ImageSource, NoteData, type RenderedNote } from "./book-assembler";
import { resolveLinkTarget } from "../../../kit-obsidian/resolve-link";
import { dataUrlToBytes } from "../../../kit/data-url";
import { freezeRenderedDom, type ExportFreezePorts } from "../../../kit/export-freeze";
import { diagramHasCommand, mermaidLoadsRemote, takeParkedAddress } from "../../../kit-obsidian/render-remote-block";
import { guardMath } from "../../../kit-obsidian/render-remote-math";
import { extractCodeBlocks, parseCodePlaceholder, PREFIX, type ExtractedCode } from "../core/code-blocks";
import { codeLinesToLeave, drawWithCode, settlePlaceholders, type Drawn } from "../../../kit/pdf/code-blocks";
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

/** `address` as a link target EPUB accepts (EPUBCheck rejects spaces, `|`, brackets and a lone `%`); `null` when it is no address. */
function linkAddress(address: string): string | null {
  try {
    return new URL(address).href.replace(/[|\\^[\]`{}"<> ]/g, encodeURIComponent).replace(/%(?![0-9a-f]{2})/gi, "%25");
  } catch {
    return null;
  }
}

/** A picture from the web is not part of the book, so it is not fetched either. The reader gets a link in its place, named like the picture; inside a link only the name, because EPUB allows no link in a link.
 *  Returns how many there were. */
function linkRemotePictures(root: HTMLElement): number {
  let count = 0;
  for (const img of Array.from(root.querySelectorAll("img"))) {
    const address = takeParkedAddress(img);
    if (address === null || !/^https?:/i.test(address)) continue;
    const text = img.getAttribute("alt")?.trim() || address;
    const href = linkAddress(address);
    if (href === null || img.closest("a") !== null) img.replaceWith(text);
    else img.replaceWith(createEl("a", { href, text }));
    count++;
  }
  return count;
}

/** The pictures of the Mermaid blocks among `codes`, by their index; `null` for one that could not be drawn or that would load something from the web. */
async function drawDiagrams(codes: readonly ExtractedCode[], draw: DiagramPort): Promise<Map<number, string | null>> {
  const pictures = new Map<number, string | null>();
  const diagrams = [...codes.entries()].filter(([, code]) => code.lang?.toLowerCase() === "mermaid");
  // A formula in a label goes through MathJax, which would fetch a picture from the web.
  const stopMath = diagrams.some(([, code]) => diagramHasCommand(code.text)) ? await guardMath(() => undefined) : null;
  try {
    for (const [i, { text }] of diagrams) {
      const mathGuarded = stopMath !== null;
      const refused = mermaidLoadsRemote(text, { guardedMath: mathGuarded }) || (!mathGuarded && diagramHasCommand(text));
      pictures.set(i, refused ? null : await draw(text));
    }
  } finally {
    stopMath?.();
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
    renderMarkdown<T>(markdown: string, sourcePath: string, use: (rendered: RenderedNote) => Promise<T>): Promise<T> {
      const draw = async (leave: ReadonlySet<number>, last: boolean): Promise<Drawn<T>> => {
        // Pull fenced code out BEFORE rendering (other plugins' post-processors would
        // replace the <pre> with unrecoverable widget DOM); re-injected after dom-to-xhtml.
        // The last attempt takes nothing out: better a block another plugin drew than a missing part of the note.
        const { markdown: stripped, codes, spans } = last ? { markdown, codes: [], spans: [] } : extractCodeBlocks(markdown, leave);
        // Mermaid is the exception: it goes into the book as a picture.
        const pictures = await drawDiagrams(codes, diagram);
        // Kit renderer: host attached to the document (Mermaid and callout icons draw), deadline, settle rule,
        // and a wait for the metadata cache of section embeds (`![[X#Heading]]` right after X was created or changed).
        return withRenderedNote({ app, markdown: stripped, sourcePath, remote: "block", ...renderOverrides }, async ({ root, findings, remote }): Promise<Drawn<T>> => {
          const missing = codeLinesToLeave(spans, settlePlaceholders(root, PREFIX));
          // An unfinished tree says nothing about a missing placeholder.
          if (missing.length > 0 && !findings.some((f) => f.kind === "render-timeout" || f.kind === "window-hidden")) return { leave: missing };
          const remotePictures = linkRemotePictures(root);
          // Freeze for a static page: a canvas becomes a picture, controls fall, note embeds become blocks the reader accepts.
          const frozen = freezeRenderedDom(root, freezePorts);
          const dropped = frozen.findings.filter((f) => f.kind === "canvas-failed").map(() => "canvas");
          for (const picture of pictures.values()) if (picture === null) dropped.push("mermaid");
          for (let i = 0; i < remotePictures; i++) dropped.push("image");
          // What an embedded note loses to the blocking; its code blocks are not taken out above.
          for (const [kind, count] of [["iframe", remote?.frames ?? 0], ["mermaid", remote?.diagrams ?? 0], ["base-cover", remote?.covers ?? 0], ["query", remote?.queries ?? 0], ["math", remote?.mathAsSource === true ? 1 : 0]] as const) {
            for (let i = 0; i < count; i++) dropped.push(kind);
          }
          placeDiagrams(root, pictures, freezePorts);
          return { done: await use({ root, codes, findings, dropped }) };
        });
      };
      return drawWithCode(draw);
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
