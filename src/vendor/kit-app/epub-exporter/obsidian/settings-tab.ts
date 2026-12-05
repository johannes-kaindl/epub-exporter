// vendored from obsidian-kit@0.131.0, src/apps/epub-exporter/obsidian/settings-tab.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { exportThemeSettingStrings } from "../../../kit-obsidian/theme-export";
import { App, Plugin, PluginSettingTab, SettingDefinitionItem } from "obsidian";
import { EpubExporterSettings } from "./settings";
import { getLang, t } from "../../../kit/i18n";
import { themeSettingDefinitions } from "../../../kit-obsidian/theme-settings";
import type { ThemeSourceStore } from "../../../kit-obsidian/theme-source-store";
import { BOOK_THEME_FRONTMATTER } from "./theme";
import { readImageApi } from "./image-api";
import { githubHelpUrls, helpSettingDefinition } from "../../../kit-obsidian/help-setting";

export class EpubSettingTab extends PluginSettingTab {
  constructor(app: App, private plugin: { settings: EpubExporterSettings; saveSettings: () => Promise<void> }, private themes: ThemeSourceStore) {
    super(app, plugin as unknown as Plugin);
  }

  // Declarative settings: the host draws the page and indexes it for the settings search from this list.
  getSettingDefinitions(): SettingDefinitionItem[] {
    return [
      // UI-STANDARD §8 help row: always the first element, before every other setting.
      helpSettingDefinition({
        ...githubHelpUrls("epub-exporter"),
        texts: {
          name: t("settings.help.name"),
          desc: t("settings.help.desc"),
          openDocs: t("settings.help.openDocs"),
          reportIssue: t("settings.help.reportIssue"),
        },
      }),
      {
        name: t("settings.output.name"),
        desc: t("settings.output.desc"),
        control: {
          type: "dropdown",
          key: "outputDestination",
          options: {
            besideNote: t("settings.output.besideNote"),
            attachmentFolder: t("settings.output.attachmentFolder"),
            customFolder: t("settings.output.customFolder"),
            share: t("settings.output.share"),
          },
        },
      },
      {
        name: t("settings.customFolder.name"),
        desc: t("settings.customFolder.desc"),
        control: { type: "folder", key: "customFolder" },
        visible: () => this.plugin.settings.outputDestination === "customFolder",
      },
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
      ...this.themeRows(),
      {
        name: t("settings.openSidebar.name"),
        desc: t("settings.openSidebar.desc"),
        control: { type: "toggle", key: "openSidebarOnStartup" },
      },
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
        // No control: this row only says why the cover command and button are there or missing.
        name: t("settings.cover.name"),
        desc: readImageApi(this.app) ? t("settings.cover.available") : t("settings.cover.missing"),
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
      {
        // The rule sits in the desc, where it is read while the toggle is decided.
        name: t("settings.folderNumberPrefix.name"),
        desc: t("settings.folderNumberPrefix.desc"),
        control: { type: "toggle", key: "folderNumberPrefix" },
      },
      {
        name: t("settings.workDir.name"),
        desc: t("settings.workDir.desc"),
        control: { type: "folder", key: "workDir" },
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
    ];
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
      strings: exportThemeSettingStrings(getLang() === "de" ? "de" : "en"),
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
    s[key] = key === "customFolder" || key === "workDir" || key === "folderIntroNames" ? String(value).trim() : value;
    await this.plugin.saveSettings();
    // The custom-folder row shows only for that destination.
    if (key === "outputDestination") this.refreshDomState();
  }
}
