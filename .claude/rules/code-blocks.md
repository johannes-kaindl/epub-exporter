---
paths:
  - "src/vendor/kit-app/epub-exporter/core/code-blocks.ts"
  - "src/vendor/kit-app/epub-exporter/core/dom-to-xhtml.ts"
  - "src/vendor/kit-app/epub-exporter/obsidian/book-assembler.ts"
---

# Code-Block-Hijack-Guard

- **`MarkdownRenderer.render` führt alle registrierten Markdown-Prozessoren fremder Plugins aus** → `<pre>` wird durch Widget-DOM ersetzt, der Originalcode ist nicht rekonstruierbar. Fenced-Code wird deshalb **vor** dem Rendern rausgezogen (Platzhalter mit Leerzeilen isoliert — sonst geht er verloren, wenn ein Fence an einer Textzeile klebt) und **nach** `dom-to-xhtml` wieder eingesetzt (App-Datei `core/code-blocks.ts`, die Zaun-Erkennung aus obsidian-kit `pure/pdf/code-blocks`; Änderungen in obsidian-kit, hier nur vendort).
