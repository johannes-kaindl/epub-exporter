// vendored from obsidian-kit@0.160.0, src/pure/folder-copy.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Abbruchsichere Kopie eines Ordners im Vault: Ziel bestimmen (mit Schutz „nicht in sich selbst“), Plan bauen, im Hilfsordner neben dem Ziel aufbauen, erst am Ende umbenennen. Kein obsidian-Import: Dateizugriffe
// kommen als `FolderCopyPort`. Herkunft: App `epub-exporter` `core/work-copy.ts` und `obsidian/work-copy.ts` (gehoben Welle 48, F26). Unterschiede, mit Grund: (1) Arbeitsordner und Suffix sind Parameter;
// (2) Fehler der Vorlage: eine Quelle, die es nicht (mehr) gibt, ergab einen leeren Zielordner, den der nächste Lauf für eine fertige Kopie hielt; `planFolderCopy` liefert dafür `null`.
import { isInFolder } from "./folder-scope";
import { checkRelPath } from "./rel-path";
import { joinVaultPath, normalizeVaultDir } from "./vault-path";

export interface FolderCopyPlan {
  /** Anzulegende Ordner, flach vor tief: das Ziel, alle seine Vorfahren und jeder Unterordner. */
  folders: string[];
  files: { from: string; to: string }[];
}

export type FolderCopyTarget =
  | { ok: true; path: string }
  | { ok: false; reason: "no-base" | "invalid-base" | "inside-base" | "contains-base" };

// Eine Grenze, die ein Schreiben bewacht, liest Namen wie das strengste Dateisystem: Groß/Klein, Punkt oder Leerzeichen am Ende.
const GUARD = { self: true, reading: "filesystem" } as const;

/** Wohin die Kopie von `originalPath` gehört: der Vault-Pfad des Originals, gespiegelt unter `baseDir`, damit gleichnamige Ordner (`docs` aus vielen Repos) nicht zusammenfallen und das Ziel allein aus dem Original folgt.
 *  Verweigert: kein Basisordner; kein Ordner im Vault (`..`, `.`, NUL); das Original ist der Basisordner oder liegt darin; das Original enthält ihn (oder ist die Wurzel). */
export function folderCopyTarget(baseDir: string, originalPath: string): FolderCopyTarget {
  const base = normalizeVaultDir(baseDir);
  const original = normalizeVaultDir(originalPath);
  if (base === "") return { ok: false, reason: "no-base" };
  if (!checkRelPath(base).ok) return { ok: false, reason: "invalid-base" };
  if (original === "") return { ok: false, reason: "contains-base" };
  if (isInFolder(original, base, GUARD)) return { ok: false, reason: "inside-base" };
  if (isInFolder(base, original, GUARD)) return { ok: false, reason: "contains-base" };
  return { ok: true, path: joinVaultPath(base, original) };
}

const depth = (path: string): number => path.split("/").length;

/** Was anzulegen und zu kopieren ist, um den Ordner `from` samt allem darunter nach `to` zu spiegeln. `entries` sind die Vault-Einträge; die außerhalb von `from` werden übergangen.
 *  `null`: `from` kommt in `entries` weder als Ordner noch mit Inhalt vor. */
export function planFolderCopy(entries: ReadonlyArray<{ path: string; isFolder: boolean }>, from: string, to: string): FolderCopyPlan | null {
  const source = normalizeVaultDir(from);
  const target = normalizeVaultDir(to);
  const prefix = `${source}/`;
  const mirror = (path: string): string => `${target}/${path.slice(prefix.length)}`;
  const below = entries.filter((e) => e.path.startsWith(prefix));
  if (below.length === 0 && !entries.some((e) => e.isFolder && e.path === source)) return null;

  const folders = new Set<string>();
  const segments = target.split("/");
  for (let i = 1; i <= segments.length; i++) folders.add(segments.slice(0, i).join("/"));
  const sub = below.filter((e) => e.isFolder).map((e) => mirror(e.path)).sort((a, b) => depth(a) - depth(b) || (a < b ? -1 : a > b ? 1 : 0));
  for (const folder of sub) folders.add(folder);
  return { folders: [...folders], files: below.filter((e) => !e.isFolder).map((e) => ({ from: e.path, to: mirror(e.path) })) };
}

export interface FolderCopyPort {
  exists(path: string): Promise<boolean>;
  createFolder(path: string): Promise<void>;
  copyFile(from: string, to: string): Promise<void>;
  /** Benennt einen Ordner um (reine Umbenennung: Links in den kopierten Dateien bleiben). Schlägt fehl, wenn das Ziel besteht. */
  renameFolder(from: string, to: string): Promise<void>;
  /** In den Papierkorb nach der Einstellung des Nutzers, nie endgültig löschen. */
  trash(path: string): Promise<void>;
}

/** Führt den Plan aus. Eine Kopie, die es schon gibt (`to`), wird nie angefasst: ihr Besitzer hat darin gearbeitet. Gebaut wird im Hilfsordner `<to><tempSuffix>` und am Ende umbenannt, damit ein Abbruch (Platte voll,
 *  Sync-Konflikt) nie eine halbe Kopie unter dem Zielnamen hinterlässt. Ein Hilfsordner aus einem früheren Abbruch geht vorher in den Papierkorb; `tempSuffix` sollte deshalb eindeutig dem Aufrufer gehören. */
export async function executeFolderCopy(port: FolderCopyPort, plan: FolderCopyPlan, to: string, tempSuffix: string): Promise<{ created: boolean }> {
  if (!tempSuffix.trim() || tempSuffix.includes("/")) throw new Error("tempSuffix must be a non-empty name suffix");
  const target = normalizeVaultDir(to);
  if (await port.exists(target)) return { created: false };
  const temp = `${target}${tempSuffix}`;
  if (await port.exists(temp)) await port.trash(temp);
  const inTemp = (path: string): string => (path === target ? temp : path.startsWith(`${target}/`) ? `${temp}${path.slice(target.length)}` : path);
  for (const folder of plan.folders) {
    const at = inTemp(folder);
    if (!(await port.exists(at))) await port.createFolder(at);
  }
  for (const file of plan.files) await port.copyFile(file.from, inTemp(file.to));
  await port.renameFolder(temp, target);
  return { created: true };
}
