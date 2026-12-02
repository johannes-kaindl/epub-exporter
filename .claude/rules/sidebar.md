---
paths:
  - "src/obsidian/hub-view.ts"
  - "src/obsidian/sidebar-render.ts"
  - "src/obsidian/sidebar-bridge.ts"
  - "src/core/sidebar-model.ts"
  - "src/core/spine-reorder.ts"
---

# Sidebar — Gotchas

Die Sidebar ist EIN kontextsensitives Panel (bewusst keine Tab-Maschinerie wie die Geschwister-Hubs); die pure Render-Funktion (`sidebar-render.ts`/`sidebar-model.ts`) ist vom `ItemView`-Mount (`hub-view.ts`) getrennt und damit node-testbar.

- **Die Notiz hinter dem Panel kommt aus `mainMarkdownView(app)` (Kit):** Ein Klick ins Panel macht das Panel zum aktiven Leaf; `getActiveViewOfType` allein liefert dann null, der Kit-Aufruf fällt auf `getMostRecentLeaf()` zurück (auch in Pop-out-Fenstern).\n- **Die Ordner-Vorschau folgt dem Vault über `watchFolder` (Kit):** gebündelt (300 ms) und erst nach `onLayoutReady`; beobachtet wird, was `bridge.previewedFolders()` nennt (Auswahl und Arbeitskopie).
- **Die Model-Key-Memoisierung überspringt den redundanten Rerender bei `active-leaf-change`;** ohne sie brauchen Buttons zwei Klicks.
- **Der Opt-in-Autostart hängt hinter `onLayoutReady`.**
