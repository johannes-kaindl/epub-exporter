// src/obsidian/deps.ts
import { App, TFile, TFolder } from "obsidian";
import { withRenderedNote, type RenderNoteOptions } from "../vendor/kit-obsidian/render-note";
import { AssemblerDeps, ImageSource, NoteData } from "./book-assembler";
import { resolveLinkTarget } from "../vendor/kit-obsidian/resolve-link";
import { dataUrlToBytes } from "../vendor/kit/data-url";
import { freezeRenderedDom, type ExportFreezePorts } from "../vendor/kit/export-freeze";
import { extractCodeBlocks } from "../core/code-blocks";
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

const withoutQuery = (url: string): string => url.split("?")[0] ?? url;

/** The vault file a renderer resource URL points to. Several files may carry the same name, so the name only narrows the
 *  search: the file whose own resource URL is the one in the page wins. Without such a file, Obsidian's reading of the name. */
function fileBehindResourceUrl(app: App, src: string, sourcePath: string): TFile | null {
  const wanted = withoutQuery(src);
  let name = wanted.slice(wanted.lastIndexOf("/") + 1);
  try { name = decodeURIComponent(name); } catch { /* a stray % stays as written */ }
  const named = app.metadataCache.getFirstLinkpathDest(name, sourcePath);
  if (named && withoutQuery(app.vault.getResourcePath(named)) === wanted) return named;
  return app.vault.getFiles().find((f) => f.name === name && withoutQuery(app.vault.getResourcePath(f)) === wanted) ?? named;
}

/** The element factory of `freezeRenderedDom` (Obsidian's global `createEl`); a test passes its own. */
const FREEZE_PORTS: ExportFreezePorts = { createEl: (tag) => createEl(tag) };

export function createAssemblerDeps(app: App, renderOverrides: RenderOverrides = {}, freezePorts: ExportFreezePorts = FREEZE_PORTS): AssemblerDeps {
  return {
    async renderMarkdown(markdown, sourcePath, use) {
      // Pull fenced code out BEFORE rendering (other plugins' post-processors would
      // replace the <pre> with unrecoverable widget DOM); re-injected after dom-to-xhtml.
      const { markdown: stripped, codes } = extractCodeBlocks(markdown);
      // Kit renderer: host attached to the document (Mermaid and callout icons draw), deadline, settle rule,
      // and a wait for the metadata cache of section embeds (`![[X#Heading]]` right after X was created or changed).
      return withRenderedNote({ app, markdown: stripped, sourcePath, ...renderOverrides }, ({ root, findings }) => {
        // Freeze for a static page: a canvas becomes a picture, controls fall, note embeds become blocks the reader accepts.
        const frozen = freezeRenderedDom(root, freezePorts);
        const dropped = frozen.findings.filter((f) => f.kind === "canvas-failed").map(() => "canvas");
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
      // The renderer's resource URL, a wikilink or Markdown link from the front matter, or a bare path. A remote
      // address is not a vault file (`resolveLinkTarget` answers "external"), so it never turns into a local namesake.
      let file: TFile | null;
      if (/^(app|capacitor):/i.test(src)) file = fileBehindResourceUrl(app, src, sourcePath);
      else {
        const hit = resolveLinkTarget(app, src, sourcePath, { exactPath: true });
        file = hit.ok ? hit.file : null;
      }
      if (!file) return null;
      return { data: new Uint8Array(await app.vault.readBinary(file)), path: file.path };
    },

    async listFolderNotes(folderPath) {
      const folder = app.vault.getFolderByPath(folderPath);
      if (!folder) return [];
      const paths: string[] = [];
      const walk = (dir: TFolder): void => {
        for (const child of dir.children) {
          if (child instanceof TFolder) walk(child);
          else if (child instanceof TFile && child.extension === "md") paths.push(child.path);
        }
      };
      walk(folder);
      return paths;
    },
  };
}
