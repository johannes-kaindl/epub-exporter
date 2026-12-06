// vendored from obsidian-kit@0.135.0, src/apps/epub-exporter/obsidian/theme.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App } from "obsidian";
import { readExportTheme, type ExportTheme } from "../../../kit-obsidian/theme-export";
import { ThemeSourceStore } from "../../../kit-obsidian/theme-source-store";
import { t } from "../../../kit/i18n";
import type { EpubExporterSettings } from "./settings";

/** Die Theme-Quelle des Buchs (Runde C): eingebaut ist das Buch-CSS, dazu Themen-Ordner und Obsidian-Themes. Eine Notiz wählt mit `book-theme`, sonst `theme`.
 *  Gelesen wird nur beim Export und in den Einstellungen, nie beim Start. */

export const BOOK_THEME_KEY = "book";
export const BOOK_THEME_FRONTMATTER = "book-theme";

export function bookThemeStore(app: App, settings: () => EpubExporterSettings): ThemeSourceStore {
  return new ThemeSourceStore({
    app,
    builtins: [{ key: BOOK_THEME_KEY, label: t("theme.builtin") }],
    defaultKey: BOOK_THEME_KEY,
    aliases: { default: BOOK_THEME_KEY },
    folder: () => settings().themesFolder,
    customCss: () => settings().customCss,
    labelPrefix: "book",
  });
}

/** Das Theme eines Exports; `frontmatter` ist das der Notiz (bei einem Ordner leer). */
export function readBookTheme(app: App, settings: EpubExporterSettings, frontmatter: Record<string, unknown>): Promise<ExportTheme> {
  return readExportTheme(bookThemeStore(app, () => settings), { frontmatter, ownKey: BOOK_THEME_FRONTMATTER, setting: settings.theme });
}
