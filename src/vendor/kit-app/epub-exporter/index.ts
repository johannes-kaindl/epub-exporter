// vendored from obsidian-kit@0.171.2, src/apps/epub-exporter/index.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** EPUB Exporter als App im Kit (Welle 42): Notiz, Buch-Notiz (`![[embeds]]` als Kapitelfolge) oder Ordner als EPUB3, mit Seitenleiste, Befehlen am Obsidian-CLI, Konsolidieren, Ordner-Import und Titelbild über `local-image-generator`.
 *  Das Plugin im Repo trägt nur Manifest, `main.ts` (Klasse `extends Plugin`, ruft `mountEpubExporter`), `styles.css` (`EPUB_EXPORTER_CSS` aus `./styles` und die Kit-Bausteine) und Doku.
 *  Kein Export über das Haupt-Barrel; vendort wird `src/apps/epub-exporter/` nach `src/vendor/kit-app/epub-exporter/`. Aufbau: `core/` (rein, node-testbar) und `obsidian/` (Laufzeit); Unbekanntes degradiert `core/dom-to-xhtml`, statt abzubrechen.
 *  Das Aussehen des Buchs kommt aus der Theme-Quelle (`obsidian/theme.ts`, `core/book-theme.ts`; Notiz-Schlüssel `book-theme`, Einstellungen Theme, Themen-Ordner, eigenes CSS). */
import type { Plugin } from "obsidian";
import { initPluginLanguage } from "../../kit-obsidian/plugin-language";
import { EpubExporterApp } from "./obsidian/app";
import type { SidebarBridge } from "./obsidian/hub-view";
import type { EpubExporterSettings } from "./obsidian/settings";
import { EPUB_EXPORTER_STRINGS } from "./strings";
import { watchExternalSettings } from "../../kit-obsidian/external-settings";

export { EPUB_EXPORTER_STRINGS, EPUB_EXPORTER_STRINGS_EN, EPUB_EXPORTER_STRINGS_DE } from "./strings";
export { EpubExporterApp } from "./obsidian/app";
export { VIEW_TYPE_EPUB_HUB } from "./obsidian/hub-view";
export type { EpubExporterSettings } from "./obsidian/settings";

/** Was `mountEpubExporter` am Plugin-Objekt bereitstellt (die Naht für GUI-Smoke, Naht-Lauf, Aufnahme-Treiber und das Dach-Werkzeug `setPluginSetting`). */
export interface EpubExporterSeam {
  settings: EpubExporterSettings;
  folderSelection: string | null;
  loadSettings(): Promise<void>;
  saveSettings(): Promise<void>;
  refreshHub(): Promise<void>;
  openHub(): Promise<void>;
  makeBridge(): SidebarBridge;
}

/** Registriert Texte, Einstellungen, Ansicht, Befehle (auch am Obsidian-CLI), Ribbon, Dateimenü und Einstellungs-Tab. Aufrufort: `onload`. */
export async function mountEpubExporter(plugin: Plugin): Promise<EpubExporterApp> {
  // Die Sprache vor jedem sichtbaren Text: Obsidian liest Befehlsnamen nur beim Registrieren.
  initPluginLanguage({ strings: EPUB_EXPORTER_STRINGS });
  const app = new EpubExporterApp(plugin);
  Object.defineProperties(plugin, {
    settings: { get: () => app.settings, set: (v: EpubExporterSettings) => { app.settings = v; }, configurable: true },
    folderSelection: { get: () => app.folderSelection, set: (v: string | null) => { app.folderSelection = v; }, configurable: true },
    loadSettings: { value: () => app.loadSettings(), configurable: true },
    saveSettings: { value: () => app.saveSettings(), configurable: true },
    refreshHub: { value: () => app.refreshHub(), configurable: true },
    openHub: { value: () => app.openHub(), configurable: true },
    makeBridge: { value: () => app.makeBridge(), configurable: true },
  });
  // Vor dem ersten loadData: Sync vom anderen Gerät neu einlesen (Kit `external-settings`).
  const external = watchExternalSettings(plugin, () => app.settings, (data) => { app.reloadSettings(data); });
  await external.start(() => app.load());
  return app;
}
