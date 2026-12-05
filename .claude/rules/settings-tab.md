---
paths:
  - "src/vendor/kit-app/epub-exporter/obsidian/settings-tab.ts"
  - "src/vendor/kit-app/epub-exporter/obsidian/settings.ts"
  - "eslint.overrides.mjs"
  - "eslint.config.mjs"
---

# Settings-Tab — deklarativ, ohne `display()`

Der Code liegt in obsidian-kit `src/apps/epub-exporter/obsidian/` (hier nur vendort); Änderungen dort.

Der Host (`minAppVersion` **1.15.1**) zeichnet den Tab und die Settings-Suche aus `getSettingDefinitions()`. Ein `display()` daneben ruft er nie, und der Lint (`obsidianmd/settings-tab/no-deprecated-display`) macht es rot: keines anlegen, keine eslint-Ausnahme. `getControlValue`/`setControlValue` sind überschrieben (Sprach-Coercion, `customFolder`-Trim, Persistenz via `saveSettings`).

- **Bedingte Zeilen nehmen `visible`.** Ändert sich nur Sichtbarkeit oder `disabled` (Zeile `customFolder` am Ausgabeziel), ruft `setControlValue` `this.refreshDomState()`; ändert sich die Zeilenliste, `this.update()`.
- **Zustand außerhalb des Tabs:** die Titelbild-Zeile hängt am fremden Bild-Plugin; die App (`obsidian/app.ts`) registriert dafür `installUpdateOnShow(settingTab)` (Kit `settings_walker`).
- **Felder in Hatch-Zeilen verlieren bei `update()` ungespeicherten Text:** bei `blur`/`change` speichern, dann `update()`.
- **Tests laufen über die Definitionen** (obsidian-kit `tests/apps/epub-exporter/obsidian/settings-tab.test.ts`), nicht über ein `display()`.
