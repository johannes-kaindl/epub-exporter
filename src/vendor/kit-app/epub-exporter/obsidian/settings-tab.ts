// vendored from obsidian-kit@0.164.3, src/apps/epub-exporter/obsidian/settings-tab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { exportThemeSettingStrings } from "../../../kit-obsidian/theme-export";
import { App, Plugin, PluginSettingTab, SettingDefinitionItem } from "obsidian";
import { EpubExporterSettings } from "./settings";
import { getLang, t } from "../../../kit/i18n";
import { themeSettingDefinitions } from "../../../kit-obsidian/theme-settings";
import type { ThemeSourceStore } from "../../../kit-obsidian/theme-source-store";
import { BOOK_THEME_FRONTMATTER } from "./theme";
import { readImageGenerationApi } from "../../../kit-obsidian/capability-apis";
import { outputDestinationSettingDefinitions } from "../../../kit-obsidian/output-destination-setting";
import { installSettingsOverviewRefresh, settingsOverviewDefinitions, type SettingsArea } from "../../../kit-obsidian/settings-overview";
import { openSidebarOnStartupSettingDefinition } from "../../../kit-obsidian/sidebar-view";

export class EpubSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: { settings: EpubExporterSettings; saveSettings: () => Promise<void> }, private themes: ThemeSourceStore) {
    super(app, plugin as unknown as Plugin);
    installSettingsOverviewRefresh(this, () => this.areas());
  }

  private get lang(): "en" | "de" { return getLang() === "de" ? "de" : "en"; }

  /** The rows of the output target: the kit's two rows (target, custom folder). Read at an export only through `readOutputTarget` (`outputTarget` in `export.ts`). */
  private storageRows(): SettingDefinitionItem[] {
    const s = this.plugin.settings;
    return [
      ...outputDestinationSettingDefinitions({
        app: this.app, lang: this.lang, fallback: "besideNote", desc: t("settings.output.desc"),
        destination: { value: () => s.outputDestination, onChange: async (value) => { s.outputDestination = value; await this.plugin.saveSettings(); } },
        folder: { value: () => s.customFolder, onChange: async (value) => { s.customFolder = value.trim(); await this.plugin.saveSettings(); } },
        refresh: () => this.refreshDomState(),
      }),
      {
        name: t("settings.workDir.name"),
        desc: t("settings.workDir.desc"),
        control: { type: "folder", key: "workDir" },
      },
    ];
  }

  /** The areas of the page (kit `settingsOverviewDefinitions`): the book's own areas first, then Storage and Appearance (Connection and Advanced have no rows here). Fewer than 20 rows: one page with sections. */
  private areas(): SettingsArea[] {
    return [
      {
        kind: "fach", name: t("settings.area.book"), desc: t("settings.area.book.desc"),
        items: [
          {
            // Dropdown, not free text: only the languages the plugin ships UI
            // strings for (de/en); labels shown in their own language.
            name: t("settings.language.name"),
            desc: t("settings.language.desc"),
            control: {
              type: "dropdown",
              key: "defaultLanguage",
              options: { en: "English", de: "Deutsch" },
            },
          },
          {
            // No control: this row only says why the cover command and button are there or missing.
            name: t("settings.cover.name"),
            desc: readImageGenerationApi(this.app) ? t("settings.cover.available") : t("settings.cover.missing"),
          },
        ],
      },
      {
        kind: "fach", name: t("settings.area.chapters"), desc: t("settings.area.chapters.desc"),
        items: [
          {
            name: t("settings.consolidateChapter.name"),
            desc: t("settings.consolidateChapter.desc"),
            control: {
              type: "dropdown",
              key: "consolidateChapterMode",
              options: {
                copy: t("settings.consolidateChapter.copy"),
                move: t("settings.consolidateChapter.move"),
              },
            },
          },
          {
            name: t("settings.consolidateAsset.name"),
            desc: t("settings.consolidateAsset.desc"),
            control: {
              type: "dropdown",
              key: "consolidateAssetMode",
              options: {
                full: t("settings.consolidateAsset.full"),
                cover: t("settings.consolidateAsset.cover"),
                none: t("settings.consolidateAsset.none"),
              },
            },
          },
        ],
      },
      {
        kind: "fach", name: t("settings.area.folderBook"), desc: t("settings.area.folderBook.desc"),
        items: [
          {
            // The rule sits in the desc, where it is read while the toggle is decided.
            name: t("settings.folderNumberPrefix.name"),
            desc: t("settings.folderNumberPrefix.desc"),
            control: { type: "toggle", key: "folderNumberPrefix" },
          },
          {
            name: t("settings.folderIntroNames.name"),
            desc: t("settings.folderIntroNames.desc"),
            control: { type: "text", key: "folderIntroNames" },
          },
          {
            name: t("settings.folderPageTitle.name"),
            desc: t("settings.folderPageTitle.desc"),
            control: {
              type: "dropdown",
              key: "folderPageTitle",
              options: {
                heading: t("settings.folderPageTitle.heading"),
                filename: t("settings.folderPageTitle.filename"),
              },
            },
          },
        ],
      },
      { kind: "storage", items: this.storageRows() },
      { kind: "appearance", items: [...this.themeRows(), openSidebarOnStartupSettingDefinition({ lang: this.lang })] },
    ];
  }

  // Declarative settings: the host draws the page and indexes it for the settings search from this list.
  getSettingDefinitions(): SettingDefinitionItem[] {
    return settingsOverviewDefinitions({ help: { repo: "epub-exporter" }, areas: this.areas(), lang: this.lang });
  }

  /** Theme, themes folder and custom CSS of the book: the rows of the kit, the same in every export plugin. */
  private themeRows(): SettingDefinitionItem[] {
    const field = (key: "theme" | "themesFolder" | "customCss") => ({
      value: () => this.plugin.settings[key],
      onChange: async (value: string) => {
        this.plugin.settings[key] = key === "customCss" ? value : value.trim();
        await this.plugin.saveSettings();
      },
    });
    return themeSettingDefinitions({
      app: this.app, store: this.themes, ownKey: BOOK_THEME_FRONTMATTER,
      theme: field("theme"), folder: field("themesFolder"), customCss: field("customCss"),
      strings: exportThemeSettingStrings(this.lang),
    });
  }

  getControlValue(key: string): unknown {
    const s = this.plugin.settings;
    // Coerce any legacy free-text language value to a valid dropdown option.
    if (key === "defaultLanguage") return s.defaultLanguage === "de" ? "de" : "en";
    return (s as unknown as Record<string, unknown>)[key];
  }

  async setControlValue(key: string, value: unknown): Promise<void> {
    const s = this.plugin.settings as unknown as Record<string, unknown>;
    s[key] = key === "workDir" || key === "folderIntroNames" ? String(value).trim() : value;
    await this.plugin.saveSettings();
  }
}
