// vendored from obsidian-kit@0.171.0, src/apps/epub-exporter/core/code-blocks.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { codePlaceholder as kitPlaceholder, extractCodeBlocks as kitExtract, parseCodePlaceholder as kitParse, type CodeSpan, type ExtractedCode } from "../../../kit/pdf/code-blocks";
import { escapeHtmlAttr, escapeHtmlText } from "../../../kit/html-escape";

export type { ExtractedCode };

// Fenced blocks leave the Markdown through the kit (`pure/pdf/code-blocks`) before it is rendered; this file names the placeholder and puts the blocks back into the XHTML.
export const PREFIX = "EPUBEXPORTERCODE";

export function codePlaceholder(i: number): string {
  return kitPlaceholder(PREFIX, i);
}

/** Index of the placeholder this text is, or null. Counterpart to codePlaceholder(). */
export function parseCodePlaceholder(text: string): number | null {
  return kitParse(text, PREFIX);
}

export function extractCodeBlocks(md: string, leave?: ReadonlySet<number>): { markdown: string; codes: ExtractedCode[]; spans: CodeSpan[] } {
  return kitExtract(md, PREFIX, leave);
}

// dom-to-xhtml strips all attributes from <p> (no whitelist entry), so a lone placeholder
// paragraph is always serialized as exactly `<p>EPUBEXPORTERCODEi</p>` regardless of any
// dir/class Obsidian added — which makes this string replacement reliable.
const PLACEHOLDER_P_RE = /<p>EPUBEXPORTERCODE(\d+)<\/p>/g;

export function restoreCodeBlocks(xhtml: string, codes: ExtractedCode[]): string {
  if (codes.length === 0) return xhtml;
  return xhtml.replace(PLACEHOLDER_P_RE, (whole, n) => {
    const code = codes[Number(n)];
    if (!code) return whole;
    const langAttr = code.lang ? ` class="language-${escapeHtmlAttr(code.lang)}"` : "";
    return `<pre><code${langAttr}>${escapeHtmlText(code.text)}</code></pre>`;
  });
}
