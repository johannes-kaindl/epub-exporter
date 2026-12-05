// Plugin-Hülle: der ganze Code liegt in der App `epub-exporter` von obsidian-kit (vendort nach `src/vendor/kit-app/epub-exporter/`, `tools/kit-sync`).
import { Plugin } from "obsidian";
import { mountEpubExporter } from "./vendor/kit-app/epub-exporter";

export default class EpubExporterPlugin extends Plugin {
  async onload(): Promise<void> {
    await mountEpubExporter(this);
  }
}
