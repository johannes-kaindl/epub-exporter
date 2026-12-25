// vendored from obsidian-kit@0.171.1, src/apps/epub-exporter/obsidian/work-copy.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { App, TFolder } from "obsidian";
import { ensureDir } from "../../../kit/ensure-dir";
import { vaultDirStore } from "../../../kit-obsidian/vault-folder";
import type { FolderCopyPort } from "../../../kit/folder-copy";

/** Suffix of the helper folder next to the target; the copy is built there and renamed to the target at the end. */
export const WORK_COPY_TEMP_SUFFIX = ".epub-exporter-tmp";

export function createWorkCopyPort(app: App): FolderCopyPort {
  return {
    exists(path) {
      // `getAbstractFileByPath`: Belegungsprobe, auch ein Ordner belegt den Namen (`getFileByPath` sähe ihn nicht).
      return Promise.resolve(app.vault.getAbstractFileByPath(path) !== null);
    },
    async createFolder(path) {
      await ensureDir(vaultDirStore(app), path);
    },
    async copyFile(from, to) {
      const file = app.vault.getFileByPath(from);
      if (!file) throw new Error(`Cannot copy, not a file: ${from}`);
      await app.vault.copy(file, to);
    },
    async renameFolder(from, to) {
      const folder = app.vault.getFolderByPath(from);
      if (!folder) throw new Error(`Cannot rename, not a folder: ${from}`);
      await app.vault.rename(folder, to);
    },
    async trash(path) {
      // `getAbstractFileByPath`: in den Papierkorb geht, was am Pfad liegt, Datei oder Ordner.
      const entry = app.vault.getAbstractFileByPath(path);
      if (entry) await app.fileManager.trashFile(entry);
    },
  };
}

/** Every entry the vault has loaded, folders flagged: the input of `planFolderCopy`, which picks the ones below the folder to copy. */
export function collectVaultEntries(app: App): Array<{ path: string; isFolder: boolean }> {
  return app.vault.getAllLoadedFiles().map((entry) => ({ path: entry.path, isFolder: entry instanceof TFolder }));
}
