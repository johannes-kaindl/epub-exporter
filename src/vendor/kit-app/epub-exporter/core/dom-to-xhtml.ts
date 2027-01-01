// vendored from obsidian-kit@0.178.0, src/apps/epub-exporter/core/dom-to-xhtml.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { escapeHtmlAttr, escapeHtmlText } from "../../../kit/html-escape";

export interface RenderContext {
  // EPUB href for an image src, or null to drop it (counts as unsupported).
  resolveImage(src: string): string | null;
  // Internal EPUB href (e.g. "chapter-03.xhtml") for a vault link target,
  // or null when the target is not part of this book (link -> plain text).
  resolveInternalLink(target: string): string | null;
  // Reports an element that was degraded (for the "N elements simplified" notice).
  onUnsupported(kind: string): void;
}

// Elements emitted verbatim (as valid XHTML tags).
const BLOCK = new Set([
  "p", "h1", "h2", "h3", "h4", "h5", "h6",
  "ul", "ol", "li", "blockquote", "pre",
  "table", "thead", "tbody", "tr", "th", "td", "hr",
]);
const INLINE = new Set(["em", "strong", "del", "s", "b", "i", "code", "sup", "sub", "span", "br"]);
const HEADINGS = new Set(["h1", "h2", "h3", "h4", "h5", "h6"]);
// Generic containers: unwrap (serialize children, drop the wrapper). Includes the common
// HTML5 sectioning/figure wrappers so a wrapped <img>/<a> is not lost to textContent.
const UNWRAP = new Set([
  "div", "section", "article",
  "figure", "figcaption", "aside", "details", "summary", "header", "footer", "main", "nav",
]);
const VOID = new Set(["br", "hr"]);
// Embedded files an e-book cannot show: document, canvas, office, audio and video. Their place in the book gets the file name.
const ATTACHMENT = /\.(pdf|canvas|docx?|xlsx?|pptx?|od[tsp]|pages|numbers|key|mp3|wav|m4a|flac|ogg|opus|3gp|mp4|m4v|mov|mkv|ogv|webm)$/i;
// Per-tag attribute whitelist — everything else is dropped for safety/validity.
const ATTR_WHITELIST: Record<string, string[]> = {
  td: ["colspan", "rowspan"],
  th: ["colspan", "rowspan"],
  ol: ["start"],
};


function serializeAttrs(el: Element, tag: string): string {
  const allow = ATTR_WHITELIST[tag];
  if (!allow) return "";
  let out = "";
  for (const name of allow) {
    const v = el.getAttribute(name);
    if (v !== null) out += ` ${name}="${escapeHtmlAttr(v)}"`;
  }
  return out;
}

export function domToXhtml(root: Node, ctx: RenderContext): string {
  return serializeChildren(root, ctx);
}

function serializeChildren(node: Node, ctx: RenderContext): string {
  let out = "";
  node.childNodes.forEach((child) => {
    out += serializeNode(child, ctx);
  });
  return out;
}

function serializeNode(node: Node, ctx: RenderContext): string {
  if (node.nodeType === 3) return escapeHtmlText(node.textContent ?? ""); // text
  if (node.nodeType !== 1) return ""; // comment/other
  const el = node as Element;
  const tag = el.tagName.toLowerCase();

  // Task-list checkbox: the box carries the state (open or done), so it becomes a text box instead of vanishing.
  if (tag === "input" && el.getAttribute("type") === "checkbox") {
    const checked = el.hasAttribute("checked") || (el as HTMLInputElement).checked === true;
    return checked ? "\u2611 " : "\u2610 ";
  }
  // An embedded file: whatever Obsidian drew (nothing, a viewer, a player), the book names the file.
  const attachment = attachmentName(el);
  if (attachment !== null) {
    ctx.onUnsupported("attachment");
    const name = escapeHtmlText(attachment);
    return tag === "div" ? `<p>${name}</p>` : name;
  }

  // The icon in a callout's title is decoration (an SVG); the title text beside it stays.
  if (el.classList.contains("callout-icon")) return "";

  if (tag === "img") {
    const href = ctx.resolveImage(el.getAttribute("src") ?? "");
    if (href === null) {
      ctx.onUnsupported("image");
      return "";
    }
    const alt = el.getAttribute("alt") ?? "";
    return `<img src="${escapeHtmlAttr(href)}" alt="${escapeHtmlAttr(alt)}"/>`;
  }

  if (tag === "a") {
    const inner = serializeChildren(el, ctx);
    const target = el.getAttribute("data-href") ?? el.getAttribute("href") ?? "";
    // obsidian:// opens a note in Obsidian; in an e-reader it is a dead link, so keep the text only.
    if (/^obsidian:\/\//i.test(target)) {
      ctx.onUnsupported("obsidian-link");
      return inner;
    }
    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(target) || target.startsWith("mailto:")) {
      return `<a href="${escapeHtmlAttr(target)}">${inner}</a>`;
    }
    const internal = ctx.resolveInternalLink(target);
    return internal ? `<a href="${escapeHtmlAttr(internal)}">${inner}</a>` : inner;
  }

  // Math (MathJax container or an element flagged with the math class) -> text.
  if (tag === "mjx-container" || el.classList.contains("math")) {
    ctx.onUnsupported("math");
    return escapeHtmlText(el.textContent ?? "");
  }

  // A callout is a div. It stays recognisable as a blockquote (the e-reader sets it apart), its type survives as a class and its
  // title is a paragraph of its own; the count stays, because the coloured box is still lost.
  if (tag === "div" && el.classList.contains("callout")) {
    ctx.onUnsupported("callout");
    const type = el.getAttribute("data-callout") ?? "";
    // A plain word only: the value comes from the note and goes into an attribute.
    const cls = /^[a-z][a-z0-9-]*$/i.test(type) ? `callout callout-${type.toLowerCase()}` : "callout";
    return `<blockquote class="${cls}">${serializeChildren(el, ctx)}</blockquote>`;
  }
  // The same for the title of an embedded note: bare text in a div, which unwrapped would be loose text between the blocks.
  if (tag === "div" && isTitleDiv(el)) {
    const title = serializeChildren(el, ctx);
    return title.trim() === "" ? "" : `<p><strong>${title}</strong></p>`;
  }

  // Generic containers -> unwrap.
  if (UNWRAP.has(tag)) {
    return serializeChildren(el, ctx);
  }

  if (BLOCK.has(tag) || INLINE.has(tag)) {
    if (VOID.has(tag)) return `<${tag}/>`;
    // The reader rejects a block inside p, inside an inline element or inside a heading, so such a wrapper is split around its
    // block children instead of nesting them. The kit's freeze step does this for note embeds only (in p, inline elements and,
    // since obsidian-kit 0.117.0, headings; measured with EPUBCheck, 2026-12-02); this covers any other block that raw HTML,
    // a renderer or a plugin puts there.
    if ((tag === "p" || INLINE.has(tag)) && emitsBlock(el)) return splitAroundBlocks(el, tag, ctx);
    if (HEADINGS.has(tag) && Array.from(el.childNodes).some(emitsBlock)) return splitAroundBlocks(el, tag, ctx);
    return `<${tag}${serializeAttrs(el, tag)}>${serializeChildren(el, ctx)}</${tag}>`;
  }

  ctx.onUnsupported(tag);
  // An unknown element around blocks (<center>, <Tabs>, <font> in raw HTML): only the wrapper goes, or its code blocks would be lost.
  if (Array.from(el.childNodes).some(emitsBlock)) return serializeChildren(el, ctx);
  // Otherwise inline-safe escaped text (NO <p> wrapper -> no invalid nesting).
  return escapeHtmlText(el.textContent ?? "");
}

// The file name of an embed that cannot go into the book, or null. Note embeds and pictures stay what they are.
function attachmentName(el: Element): string | null {
  if (!el.classList.contains("internal-embed") || el.classList.contains("markdown-embed")) return null;
  const path = (el.getAttribute("src") ?? "").split("#")[0] ?? "";
  const empty = el.textContent?.trim() === "" && el.querySelector("img") === null;
  if (!ATTACHMENT.test(path) && !el.classList.contains("file-embed") && !(empty && /\.(?!md$|base$)[a-z0-9]{1,8}$/i.test(path))) return null;
  return path.slice(path.lastIndexOf("/") + 1) || null;
}

function isTitleDiv(el: Element): boolean {
  return el.classList.contains("callout-title") || el.classList.contains("markdown-embed-title");
}

// Does this node come out of serializeNode as (or containing) a block element? Mirrors the branches above: math, images and
// checkboxes come out as text or inline markup; containers, inline wrappers and unknown elements pass their children's answer through.
function emitsBlock(node: Node): boolean {
  if (node.nodeType !== 1) return false;
  const el = node as Element;
  const tag = el.tagName.toLowerCase();
  if (attachmentName(el) !== null) return tag === "div";
  if (el.classList.contains("callout-icon") || tag === "mjx-container" || el.classList.contains("math")) return false;
  if (tag === "div" && (el.classList.contains("callout") || isTitleDiv(el))) return true;
  if (BLOCK.has(tag)) return true;
  if (tag === "img" || tag === "input") return false;
  // Containers, inline wrappers, links and unknown elements pass their children's answer through.
  return Array.from(el.childNodes).some(emitsBlock);
}

// Emits the block children as they are and wraps each run of inline content between them in its own copy of the wrapper
// (`tag`), so <p>a<span><h1>T</h1></span>b</p> becomes <p>a</p><h1>T</h1><p>b</p>. A run of only whitespace is dropped.
function splitAroundBlocks(el: Element, tag: string, ctx: RenderContext): string {
  const open = `<${tag}${serializeAttrs(el, tag)}>`;
  let out = "";
  let run = "";
  const flush = (): void => {
    if (run.trim() !== "") out += `${open}${run}</${tag}>`;
    run = "";
  };
  el.childNodes.forEach((child) => {
    if (emitsBlock(child)) {
      flush();
      out += serializeNode(child, ctx);
    } else {
      run += serializeNode(child, ctx);
    }
  });
  flush();
  return out;
}
