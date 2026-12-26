// vendored from obsidian-kit@0.171.2, src/apps/epub-exporter/obsidian/import.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, TFile, stringifyYaml } from "obsidian";
import { ImportPlan } from "../core/import-plan";
import { createNote, type CreateNoteResult } from "../../../kit-obsidian/create-note";

export interface ImportPort {
  /** Creates `<folder>/<name>.md`; an occupied name creates nothing (`code: "exists"`). */
  createNote(folder: string, name: string, content: string): Promise<CreateNoteResult>;
}

export function createImportPort(app: App): ImportPort {
  return {
    createNote: (folder, name, content) => createNote(app, { folder, name, content, caller: "epub-exporter", ifExists: "reject", origin: "own" }),
  };
}
// List the .md basenames directly inside a folder (for buildImportPlan).
export function folderMdBasenames(app: App, folderPath: string): string[] {
  const folder = app.vault.getFolderByPath(folderPath);
  if (!folder) return [];
  return folder.children
    .filter((c): c is TFile => c instanceof TFile && c.extension === "md")
    .map((f) => f.basename);
}

export interface ImportResult { created: boolean; notePath: string; }

/** Creates the book note of a folder. An existing one is left as it is (`created: false`); any other failure throws. */
export async function executeImport(
  port: ImportPort,
  folderPath: string,
  plan: ImportPlan
): Promise<ImportResult> {
  const yaml = stringifyYaml(plan.frontmatter).trimEnd();
  const content = `---\n${yaml}\n---\n\n${plan.body}\n`;
  const result = await port.createNote(folderPath, plan.bookNoteName.replace(/\.md$/, ""), content);
  if (result.ok) return { created: true, notePath: result.path };
  if (result.code === "exists") return { created: false, notePath: result.path };
  throw new Error(result.message);
}
