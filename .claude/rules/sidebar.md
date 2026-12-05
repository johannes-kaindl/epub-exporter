---
paths:
  - "src/vendor/kit-app/epub-exporter/obsidian/hub-view.ts"
  - "src/vendor/kit-app/epub-exporter/obsidian/sidebar-render.ts"
  - "src/vendor/kit-app/epub-exporter/obsidian/sidebar-bridge.ts"
  - "src/vendor/kit-app/epub-exporter/core/sidebar-model.ts"
  - "src/vendor/kit-app/epub-exporter/core/spine-reorder.ts"
---

# Sidebar — Gotchas

Der Code liegt in obsidian-kit `src/apps/epub-exporter/` (hier nur vendort); Änderungen dort.

Die Sidebar ist EIN kontextsensitives Panel (bewusst keine Tab-Maschinerie wie die Geschwister-Hubs); die pure Render-Funktion (`sidebar-render.ts`/`sidebar-model.ts`) ist vom `ItemView`-Mount (`hub-view.ts`) getrennt und damit node-testbar.

- **Die Notiz hinter dem Panel kommt aus `mainMarkdownView(app)` (Kit):** Ein Klick ins Panel macht das Panel zum aktiven Leaf; `getActiveViewOfType` allein liefert dann null, der Kit-Aufruf fällt auf `getMostRecentLeaf()` zurück (auch in Pop-out-Fenstern).\n- **Die Ordner-Vorschau folgt dem Vault über `watchFolder` (Kit):** gebündelt (300 ms) und erst nach `onLayoutReady`; beobachtet wird, was `bridge.previewedFolders()` nennt (Auswahl und Arbeitskopie).
- **Die Model-Key-Memoisierung überspringt den redundanten Rerender bei `active-leaf-change`;** ohne sie brauchen Buttons zwei Klicks.
- **Der Opt-in-Autostart hängt hinter `onLayoutReady`.**
