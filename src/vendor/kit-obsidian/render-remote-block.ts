// vendored from obsidian-kit@0.171.2, src/obsidian/render-remote-block.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// render-remote-block.ts — eine Notiz für einen Export zeichnen, ohne dass der Browser dabei eine Netz-Adresse abruft. `withRenderedNote({ …, remote: "block" })` schaltet es ein; dieses Modul trägt die Regeln.
//
// Warum: Gezeichnet wird am Dokument, dort lädt der Browser jede Adresse, sobald das Element steht. Gemessen 2026-12-23 (Obsidian 1.16.2, lokaler Server): 21 von 21 Adressen ohne Schutz. Ein Export über viele fremde Notizen ruft damit
// lauter Seiten auf, die niemand angesehen hat (Zählpixel). Herkunft: `apps/hypertext-exporter/obsidian/render.ts` (Welle 50, Urteile 16 und 17), gehoben für epub-exporter.
//
// Zwei Schichten:
//   (1) Im TEXT wird stillgelegt, was schon beim ERZEUGEN lädt ({@link disarmCreationLoads}): jede rohe Marke mit Netz-Adresse (außer dem Ziel eines `<a>`), ein Mermaid-Block, der laden könnte (er wird zu `text`), Bild-Markdown auf Video-Seiten
//       (Obsidian macht daraus sofort ein `iframe`; es wird ein Link) und Formeln mit MathJax-Befehlen, die laden können. Bei `img`, `video`, `audio` und `source` wandert nur die Adresse nach `data-okit-remote-*`, das Element bleibt.
//       Jede andere Marke verliert nur, was an ihr lädt; ein Rahmen wird ein Link, `<style>` und `<script>` werden samt Inhalt ein leerer Kommentar (Obsidian zeigt sie ohnehin nicht). Besteht der Text danach nicht dieselbe Prüfung, die eine ladende Marke
//       findet, gilt für die ganze Notiz der strenge Weg: Die Marke verliert ihr `<` und steht als Text da.
//       Ein erst aus Makros zusammengesetztes `url(` sieht nur Schicht 2.
//       Diagramme prüft {@link holdDiagrams} noch einmal am gebauten Baum, unmittelbar bevor Obsidian sie zeichnet.
//   (2) Was der Renderer erzeugt, nimmt ein Beobachter am Host weg ({@link watchRemote}); der Rückruf läuft als Mikroaufgabe nach dem Einfügen und kommt dem Laden zuvor (gemessen an `<img>`, `<video>`, `<audio>`, `source`, `srcset`).
//
// Der Verbraucher entscheidet, was an der Stelle eines Netzbildes steht: {@link takeParkedAddress} gibt die geparkte Adresse her. Wer es übergeht, behält ein leeres Bild ({@link BLANK_IMAGE}).
//
// Grenzen: Belegt ist die Sperre am Rechner. In WebKit (iPhone, iPad) lud ein gewöhnliches Netzbild trotz (2) in 12 von 12 Läufen (Welle 50, Urteil 49; an einem Gerät nicht gemessen).
// Außerdem gilt: (1) liest nur den Text dieser Notiz, nicht den einer eingebetteten. Steht dort `<video poster="https://…">`, ein Stil mit `url()` oder ein Bild-Markdown auf YouTube oder X, lädt es einmal, bevor (2) es wegnimmt.
// `dom-guard` taugt hier nicht: Er ist für Modelltext, und sein zweiter Durchgang nimmt auch lokale Bildquellen weg.
import { MarkdownPreviewRenderer, type MarkdownPostProcessor } from "obsidian";
import { imageSourceKind } from "../kit/image-source";
import { scanHtml, type HtmlAttribute, type HtmlTag } from "../kit/html-scan";
import { findInlineCodeSpans } from "../kit/code-spans";
import { decodeEntities } from "../kit/decode-entities";
import { listAllFences } from "../kit/fences";
import { cssLoadsRemote, isLocalRef, LOADING_ATTRS, mermaidLoadsRemote as mermaidMayLoad, neutralizeRemoteResources, SRCSET_ATTRS } from "../kit/safe-markdown";
import { neutralizeRemoteResourcesInTree } from "../kit/remote-resources";

const PARKED_PREFIX = "data-okit-remote-";

const TAG_WINDOW = 256;
const LINE_PREFIX = /^(?:[ \t]*>)*/;
/** Vor einer Marke, die ihre Zeile beginnt (im Zitat sind die `>` schon Leerzeichen). */
const LINE_START = /^[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)*$/;
const LIST_MARKER = /^[ \t]*(?:[-*+]|\d+[.)])[ \t]+/;
const HTML_LINE = /^(?:[ \t]*>)*[ \t]*(?:(?:[-*+]|\d+[.)])[ \t]+)?<[a-zA-Z/!?]/;
const RAW_BLOCK = /<(\/?)(?:pre|script|style|textarea)(?=[\s/>]|$)/gi;
/** Der HTML-Block, der über Leerzeilen läuft (CommonMark, Art 1): sein Anfang am Zeilenanfang, sein Ende irgendwo in einer Zeile. */
const RAW_START = /^ {0,3}<(?:pre|script|style)(?=[\s>]|$)/i;
const RAW_END = /<\/(?:pre|script|style)>/i;
/** Was einen HTML-Block am Ende seiner Zeile beendet. */
const BLOCK_END = /<\/(?:pre|script|style)>|-->/i;
/** Ein Kommentar, der in seiner Zeile endet. */
const COMMENT_LINE = /^ {0,3}<!--.*-->/;
/** Obsidian macht nur aus `www.`, `m.` und der nackten Adresse ein Video (1.16.2 gelesen); hier zählt jede Unterdomäne, außer den Vorschaubildern auf `img.youtube.com`. */
const VIDEO_HOST = String.raw`\s*<?\s*(?:https?:)?\/\/(?!img\.youtube\.com\/)(?:[\w-]+\.)*(?:youtube(?:-nocookie)?\.com|youtu\.be|twitter\.com|x\.com)(?=[\/?#)>\s]|$)`;

const indentOf = (text: string): number => (/^[ \t]*/.exec(text)?.[0] ?? '').replace(/\t/g, '    ').length;
const firstUrl = (text: string): string => /(?:https?:)?\/\/[^\s"'()<>,]+/i.exec(text)?.[0] ?? text.slice(0, 200);
/** `getUrl(` oder `curl(` sind andere Namen und laden nichts; ein Bindestrich davor zählt als Grenze (`-webkit-image-set(`). */
const cssRemote = (value: string): boolean => cssLoadsRemote(decodeEntities(value, 'html').replace(/([a-z0-9_])(?:url|src|image-set)\(/gi, '$1('), false);

/** Die Marke, die bei `at` beginnt; `null`, wenn dort keine steht. Das Fenster wächst mit der Marke; ist das Budget für lange Marken verbraucht, `'over'`. */
function tagAt(text: string, at: number, budget: { left: number }): { tag: HtmlTag; source: string } | 'over' | null {
  for (let width = TAG_WINDOW; ; width *= 4) {
    if (width > TAG_WINDOW * 16 && (budget.left -= width) < 0) return 'over';
    const part = text.slice(at, at + width);
    const tag = scanHtml(part).tags[0];
    if (tag !== undefined && !tag.closed && at + width < text.length) continue;
    return tag === undefined || tag.from !== 0 ? null : { tag, source: part.slice(0, tag.to) };
  }
}

/** `file:///…` nennt eine Datei auf diesem Rechner. Mit einem Rechnernamen (`file://rechner/…`, unter Windows auch `file:////rechner/…`) geht die Anfrage ins Netz. */
function isLocalFile(value: string): boolean {
  const path = /^\s*file:\/\/\/(.*)$/is.exec(decodeEntities(value, 'html'))?.[1];
  if (path === undefined) return false;
  try {
    const first = decodeURIComponent(path).charAt(0);
    return first > ' ' && first !== '/' && first !== '\\';
  } catch {
    return false;
  }
}

const isLink = (tag: HtmlTag): boolean => tag.name === 'a' || tag.name === 'area';

/** Lädt dieses Attribut etwas? Beim `<a>` zählt sein Ziel nicht (es braucht einen Klick), ein `style` daran schon. */
function attributeLoads(tag: HtmlTag, a: HtmlAttribute): boolean {
  if (cssRemote(a.value)) return true;
  if (isLink(tag)) return false;
  const remote = (value: string): boolean => !isLocalRef(decodeEntities(value, 'html'), false);
  if (a.name === 'src' && PARKABLE.has(tag.name) && isLocalFile(a.value)) return false;
  return (LOADING_ATTRS.has(a.name) && remote(a.value)) ||
    (SRCSET_ATTRS.has(a.name) && a.value.split(/[\s,]+/).some((t) => t !== '' && remote(t))) ||
    ((a.name === 'href' || a.name === 'xlink:href') && remote(a.value));
}

/** Lädt die Marke etwas aus dem Netz? */
function tagLoads(tag: HtmlTag, source: string): boolean {
  if (tag.closing) return false;
  if (tag.attributes.some((a) => attributeLoads(tag, a))) return true;
  if (isLink(tag)) return false;
  if (tag.name === 'style') return true;
  // Eine Datei auf diesem Rechner hält `neutralizeRemoteResources` für fremd.
  const file = PARKABLE.has(tag.name) ? tag.attributes.find((a) => a.name === 'src' && isLocalFile(a.value)) : undefined;
  const judged = file === undefined ? source : `${source.slice(0, file.from)}"x"${source.slice(file.to)}`;
  return neutralizeRemoteResources(judged) !== judged;
}

/** Elemente, deren Adresse der Verbraucher zu einem Hinweis mit Link machen kann ({@link takeParkedAddress}). */
const PARKABLE = new Set(['img', 'video', 'audio', 'source']);

/** Die Marke mit geparkter Netz-Adresse (`data-okit-remote-src` bzw. `-poster`); `null`, wenn sie danach noch etwas lädt oder nicht so eindeutig ist, dass man sie umschreiben darf.
 *  Ein Bild mit eigener Quelle verliert nur sein `srcset`; `onRemoved` bekommt dessen Adresse. */
function parked(tag: HtmlTag, source: string, onRemoved: (ref: string) => void): string | null {
  if (!tag.closed || !PARKABLE.has(tag.name) || source.indexOf('<', 1) !== -1) return null;
  const bare = (value: string): boolean => /^\/\/[^\s/\\]/.test(decodeEntities(value, 'html'));
  const remote = (value: string): boolean => bare(value) || imageSourceKind(decodeEntities(value, 'html')) === 'remote';
  // Der Verbraucher macht aus der Adresse einen Link, dafür braucht sie ein Protokoll.
  const full = (value: string): string => (bare(value) ? `https:${value}` : value);
  let out = `<${tag.name}`;
  let src = '';
  let ownSrc = false;
  const keepsSource = tag.name === 'img' && tag.attributes.some((a) => a.name === 'src' && a.value.trim() !== '' && !attributeLoads(tag, a));
  for (const a of tag.attributes) {
    const raw = a.from === a.to ? '' : `=${source.slice(a.from, a.to)}`;
    if (a.name === 'srcset') {
      src ||= a.value.split(/[\s,]+/).find(remote) ?? '';
      if (src === '') out += ` ${a.name}${raw}`;
    } else if ((a.name === 'src' || a.name === 'poster') && remote(a.value)) out += ` ${PARKED_PREFIX}${a.name}${bare(a.value) ? `="${full(a.value).replace(/"/g, '&quot;')}"` : raw}`;
    else {
      ownSrc ||= a.name === 'src';
      out += ` ${a.name}${raw}`;
    }
  }
  if (src !== '' && !keepsSource && !out.includes(` ${PARKED_PREFIX}src=`)) out += ` ${PARKED_PREFIX}src="${full(src).replace(/"/g, '&quot;')}"`;
  // Ohne Quelle meldet ein Bild nie `load` (siehe `BLANK_IMAGE`).
  if (tag.name === 'img' && !ownSrc) out += ` src="${BLANK_IMAGE}"`;
  out += tag.selfClosing ? ' />' : '>';
  const after = scanHtml(out).tags[0];
  if (after === undefined || tagLoads(after, out)) return null;
  if (keepsSource && src !== '') onRemoved(src);
  return out;
}

/** Zeichen, mit denen Markdown oder HTML etwas anfängt, als Zahlen-Entity: Der Text liest sich in einem HTML-Block und in einem Absatz gleich. */
const plainText = (text: string): string => text.replace(/[^\p{L}\p{N} ]/gu, (c) => `&#${String(c.codePointAt(0))};`);

/** Elemente, deren Inhalt der Browser nie als Seite zeigt. Er fällt mit weg, sonst stünde er danach als Text da. */
const HIDDEN_CONTENT = new Set(['iframe', 'script', 'style']);
/** Elemente, die ohne Endmarke alles danach verschlucken. */
const SWALLOWS = /<(?:!--|(?:script|style|textarea|title|xmp|noembed|noframes|template|select)(?=[\s/>]))/i;
const END_MARK = /<\/(?:script|style)>$/i;

/** Wie tief eine Zeile im Zitat steht. */
const depthOf = (line: string): number => (LINE_PREFIX.exec(line)?.[0] ?? '').replace(/[^>]/g, '').length;

/** Wo eine Marke steht. `opens`: ganz links unter einer Leerzeile, dort beginnt mit `<style>` und `<script>` ein eigener Block. `first`: Sie beginnt einen HTML-Block. `html`: in einem HTML-Block. `row`: der Anfang ihrer Zeile. */
interface Place { opens: boolean; first: boolean; html: boolean; row: number }

/** Das Ende des Elements, dessen Marke bei `to` aufhört, oder `null`, wenn Obsidian Text davor zeigen könnte: Der stünde sonst nicht im Export.
 *  Ein `<style>`- oder `<script>`-Block läuft über Leerzeilen bis zur ersten Endmarke seiner Art (CommonMark, HTML-Block 1); jeder andere HTML-Block endet an der Leerzeile, ein Absatz schon an der nächsten Überschrift. */
function hiddenEnd(text: string, seen: string, at: number, to: number, name: string, place: Place, ends: Map<string, { end: number; name: string }>): number | null {
  const frame = name === 'iframe';
  const kind = frame ? 'iframe' : 'raw';
  // Ein Ende für alle Marken davor: So liest auch eine Notiz mit tausend offenen `<style>` den Text nur einmal.
  let next = ends.get(kind);
  if (next === undefined || next.end < to) {
    const close = frame ? /<\/(iframe)(?=[\s/>])[^<>]*>/gi : /<\/(pre|script|style)(?=[\s/>])[^<>]*>/gi;
    close.lastIndex = to;
    const m = close.exec(seen);
    next = { end: m === null ? Infinity : m.index + m[0].length, name: (m?.[1] ?? '').toLowerCase() };
    ends.set(kind, next);
  }
  const { end } = next;
  if (next.name !== name) return null;
  if (place.opens && !frame) return end;
  if (end - to > TAG_WINDOW * 64) return null;
  const inner = seen.slice(to, end);
  // Ein `-->` oder `</script>` darin beendet, was davor offen ist, und ein Zaun kann dort beginnen: Das bleibt stehen.
  if (inner.includes('-->')) return null;
  if (frame && /<iframe|<\/(?:pre|script|style)>|`{3}|~{3}/i.test(inner)) return null;
  if (!inner.includes('\n')) return end;
  // Beginnt mitten im Rahmen eine Überschrift oder ein Listenpunkt, kann der HTML-Block dort enden: Obsidian zeigt den Text. Nur beim Rahmen, `* {` ist in CSS kein Listenpunkt.
  if (frame && /\n(?:[ \t]*>)*[ \t]*(?:#{1,6}[ \t]|[-*+][ \t]|\d+[.)][ \t])/.test(inner)) return null;
  // Steht davor in der Zeile schon eine Endmarke, endet der HTML-Block mit ihr: Die nächste Zeile zeigt Obsidian als Text.
  if (BLOCK_END.test(seen.slice(place.row, at))) return null;
  if (!place.html || /\n[ \t\r]*\n/.test(inner)) return null;
  const depths = text.slice(place.row, end).split('\n').map(depthOf);
  return depths.every((d) => d === depths[0]) ? end : null;
}

/** Was an die Stelle der ladenden Marke bei `at` tritt, und bis wohin: Der Rahmen wird ein Link, `<style>` und `<script>` werden ein leerer Kommentar, jede andere Marke verliert ihre ladenden Attribute. `null`, wenn die Stelle nicht eindeutig ist, `'strict'`, wenn deshalb die ganze Notiz den strengen Weg braucht,
 *  und bei Bild, Ton und Video, die {@link parked} nicht umschreiben konnte: Ohne Quelle meldet ein Bild nie `load`. */
function softened(text: string, seen: string, at: number, tag: HtmlTag, source: string, place: Place, ends: Map<string, { end: number; name: string }>, onRemoved: (ref: string) => void, onFrame: () => void): { from: number; to: number; insert: string } | 'strict' | null {
  if (!tag.closed || PARKABLE.has(tag.name) || source.indexOf('<', 1) !== -1) return null;
  let to = at + source.length;
  if (HIDDEN_CONTENT.has(tag.name)) {
    const end = hiddenEnd(text, seen, at, to, tag.name, place, ends);
    if (end !== null) to = end;
    else if (tag.name !== 'iframe') return null;
    // Der Inhalt des Rahmens bleibt stehen: Ein `<script>` oder ein offener Kommentar darin verschluckte, was folgt.
    else if (SWALLOWS.test(seen.slice(to, Math.min(ends.get('iframe')?.end ?? to, to + TAG_WINDOW * 64)))) return 'strict';
  }
  const lost = tag.attributes.filter((a) => attributeLoads(tag, a));
  if (tag.name === 'iframe') {
    const address = decodeEntities(tag.attributes.find((a) => a.name === 'src')?.value ?? '', 'html').trim();
    if (!/^(?:https?:)?\/\/[^\s/]/i.test(address)) return null;
    const href = address.startsWith('//') ? `https:${address}` : address;
    onFrame();
    const link = `<a href="${plainText(href)}">${plainText(href)}</a>`;
    // Ein Rahmen am Zeilenanfang beginnt einen HTML-Block, ein Link nicht: Mit `<div>` liest sich, was darunter steht, wie zuvor.
    return { from: at, to, insert: place.first ? `<div>${link}</div>` : link };
  }
  for (const a of lost) onRemoved(firstUrl(a.value));
  // Ein leerer Kommentar statt nichts: Er trennt, was davor und dahinter steht (`![a](ht<style></style>tp://…)` würde sonst ein Bild), und beginnt und endet als HTML-Block wie das Element.
  // Die Endmarke bleibt: Sie beendet auch einen Block, der weiter oben begann, sonst verschluckte der den Text danach. Allein zeigt der Browser sie nicht.
  if (HIDDEN_CONTENT.has(tag.name)) return { from: at, to, insert: `<!-- -->${END_MARK.exec(text.slice(at, to))?.[0] ?? ''}` };
  const kept = tag.attributes.filter((a) => !lost.includes(a)).map((a) => ` ${a.name}${a.from === a.to ? '' : `=${source.slice(a.from, a.to)}`}`).join('');
  const insert = `<${tag.name}${kept}${tag.selfClosing ? ' /' : ''}>`;
  const left = scanHtml(insert).tags[0];
  return left === undefined || tagLoads(left, insert) ? null : { from: at, to, insert };
}

/** Die Stellen aller ladenden Marken in `text`, jedes `<` für sich gelesen (eine nie geschlossene Quote verschluckt so keine folgende Marke). Was zu teuer zu lesen ist, gilt als ladend. */
function loadingTags(text: string): { at: number; source: string; tag?: HtmlTag }[] {
  const out: { at: number; source: string; tag?: HtmlTag }[] = [];
  const budget = { left: 4 * text.length + 1_000_000 };
  for (const m of text.matchAll(/<(?=[a-zA-Z])/g)) {
    const hit = tagAt(text, m.index, budget);
    if (hit === 'over') out.push({ at: m.index, source: text.slice(m.index, m.index + 200) });
    else if (hit !== null && tagLoads(hit.tag, hit.source)) out.push({ at: m.index, source: hit.source, tag: hit.tag });
  }
  return out;
}

/** Könnte das Diagramm beim Zeichnen etwas laden? Die Prüfung aus code-kit; im Zweifel ja. Eine Adresse, die nur als Text oder hinter `click` steht, zählt nicht, solange nichts im Diagramm ein Bild aufnimmt. `body` ist der Text des Codeblocks. */
export function mermaidLoadsRemote(body: string): boolean {
  return mermaidMayLoad(body, { links: true });
}

/** Zeilen, die Code sind und wörtlich bleiben: Zäune (auch in Liste und Zitat) und eingerückte Blöcke. In einem HTML-Block ist nichts davon Code. Mermaid-Zäune, die laden, werden hier zu `text`. */
interface LineKinds {
  code: Set<number>;
  html: Set<number>;
  /** Ein Zaun direkt unter rohem HTML: Manchmal ist er für Obsidian doch Code. Dort bleibt es bei `&lt;`, ein Link läse sich im Code schlechter. */
  unsure: Set<number>;
}
function codeLines(lines: string[], markdown: string, onRemoved: (ref: string) => void): LineKinds {
  const code = new Set<number>();
  const html = new Set<number>();
  const unsure = new Set<number>();
  let rawOpen = false;
  let blockEnded = false; // der HTML-Block endete in der Zeile davor: eingerückt folgt darauf Code
  let listInHtml = false;
  let depth = 0;
  let moved = false; // die Zitattiefe wechselte in diesem Absatz
  let shiftedFrom = lines.length;
  const fences = new Map(listAllFences(markdown).map((f) => [f.openLine, f]));
  let inHtml = false;
  let raw = 0;
  let afterBlank = true;
  let inIndented = false;
  let listColumn = 0;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? '';
    const rest = line.replace(LINE_PREFIX, '').replace(/\r$/, '');
    if (rest.trim() === '') {
      inHtml = false;
      afterBlank = true;
      moved = false;
      if (raw > 0) html.add(i);
      continue;
    }
    const fence = fences.get(i);
    // Ein ladender Mermaid-Block wird auch dann still gelegt, wenn er scheinbar in einem HTML-Block steht: die Absatzregeln hier sind gröber als die von Obsidian.
    if (fence !== undefined && /^mermaid(?![\w-])/.test(fence.lang) && mermaidLoadsRemote(fence.body)) {
      lines[i] = line.replace(/mermaid/i, 'text');
      onRemoved(firstUrl(fence.body));
    }
    if (fence !== undefined) for (let k = i; k <= fence.closeLine; k++) unsure.add(k);
    // Endet der HTML-Block mitten in diesem Zaun, öffnet die schließende Zeile einen neuen: ab hier ist offen, was Code ist.
    if (fence !== undefined && (inHtml || rawOpen) && lines.slice(i, fence.closeLine + 1).some((l) => (rawOpen ? RAW_END.test(l) : l.replace(LINE_PREFIX, '').trim() === ''))) shiftedFrom = Math.min(shiftedFrom, i);
    if (fence !== undefined && !inHtml && raw === 0) {
      for (let k = i; k <= fence.closeLine; k++) code.add(k);
      i = fence.closeLine;
      afterBlank = true; // nach Zaun und Überschrift darf ein eingerückter Block ohne Leerzeile folgen
      continue;
    }
    const indent = indentOf(/^[ \t]*>/.test(line) ? rest.replace(/^ /, '') : rest); // hinter `>` gehört ein Leerzeichen zum Zitat
    if (!inHtml && raw === 0 && (afterBlank || inIndented) && indent >= listColumn + 4) {
      code.add(i);
      inIndented = true;
      afterBlank = false;
      continue;
    }
    inIndented = false;
    const quotes = depthOf(line);
    moved ||= quotes !== depth;
    // Eingerückt und trotzdem nicht sicher Text: Obsidian könnte hier Code lesen.
    if (indent >= 4 && (blockEnded || listInHtml || moved || (raw > 0 && !rawOpen))) unsure.add(i);
    else blockEnded = false;
    depth = quotes;
    if (/`{3}|~{3}/.test(rest)) unsure.add(i);
    const marker = LIST_MARKER.exec(rest)?.[0] ?? (/^\[\^[^\]]+\]:/.test(rest) ? '    ' : undefined); // eine Fußnote rückt ihre Absätze wie ein Listenpunkt ein
    if (marker !== undefined) {
      listColumn = Math.max(listColumn, marker.length);
      listInHtml ||= inHtml || rawOpen;
    } else if (indent === 0 && afterBlank) {
      listColumn = 0;
      listInHtml = false;
    }
    afterBlank = /^#{1,6}[ \t]/.test(rest);
    if (rawOpen || (!inHtml && RAW_START.test(rest))) {
      rawOpen = !RAW_END.test(rest);
      blockEnded = !rawOpen;
    } else if (!inHtml && COMMENT_LINE.test(rest)) blockEnded = true;
    if (HTML_LINE.test(line)) inHtml = true;
    if (inHtml || raw > 0) html.add(i);
    for (const m of line.matchAll(RAW_BLOCK)) raw = m[1] === '/' ? Math.max(0, raw - 1) : raw + 1;
  }
  for (let k = shiftedFrom; k < lines.length; k++) unsure.add(k);
  return { code, html, unsure };
}

/** Zahl der `$`-Läufe ohne `\\` davor (ohne Lookbehind, iOS vor 16.4 kennt keinen). */
const dollarRuns = (text: string): number => text.replace(/\\\$/g, ' ').match(/\$+/g)?.length ?? 0;

/** Die Code-Spannen einer Textzeile. Je Zeile gelesen: eine Spanne über Zeilen gilt als Text. */
function spansOf(line: string): { start: number; end: number }[] {
  const table = /^(?:[ \t]*>)*[ \t]*\|/.test(line);
  return findInlineCodeSpans(line).filter((s) => !table || !line.slice(s.start, s.end).replace(/\\\|/g, '').includes('|'));
}

const normalizedLabel = (label: string): string => label.trim().replace(/\s+/g, ' ').toLowerCase();

/** Ein Stück Text ohne Code-Zeilen: ladende Marken werden geparkt, verlieren ihre ladenden Attribute (`soft`, {@link softened}) oder ihr `<`, Bild-Markdown auf Video-Seiten sein `!`. `null` (nur bei `soft`): Die Notiz braucht den strengen Weg. */
function disarmProse(lines: string[], kinds: LineKinds, offset: number, labels: ReadonlySet<string>, soft: boolean, onRemoved: (ref: string) => void, onFrame: () => void): string[] | null {
  const { html: htmlLines, unsure } = kinds;
  const text = lines.join('\n');
  // Nur zum Lesen: das `>` am Zeilenanfang schließt im Zitat keine Marke. Gleiche Länge, also gleiche Stellen.
  const seen = lines.map((l) => l.replace(LINE_PREFIX, (p) => p.replace(/>/g, ' '))).join('\n');
  // Ein Backtick in einer Marke (`title="`"`) öffnet keine Code-Spanne; dann zählt im ganzen Stück keine.
  const budget = { left: 4 * text.length + 1_000_000 };
  const tagHoldsBacktick = text.includes('`') && Array.from(seen.matchAll(/<(?=[a-zA-Z])/g)).some((m) => {
    const hit = tagAt(seen, m.index, budget);
    return hit === 'over' || (hit !== null && hit.tag.closed && hit.source.includes('`'));
  });
  const spans: { start: number; end: number }[] = [];
  let at = 0;
  lines.forEach((line, i) => {
    if (!tagHoldsBacktick && !htmlLines.has(offset + i)) for (const s of spansOf(line)) spans.push({ start: at + s.start, end: at + s.end });
    at += line.length + 1;
  });
  const inCode = (pos: number): boolean => {
    let low = 0; // Spannen sind geordnet und überlappen nicht
    for (let high = spans.length; low < high;) {
      const mid = (low + high) >> 1;
      if ((spans[mid]?.end ?? 0) <= pos) low = mid + 1;
      else high = mid;
    }
    return pos >= (spans[low]?.start ?? Infinity);
  };
  const edits: { at: number; remove: number; insert: string }[] = [];
  const parkedRanges: { from: number; to: number }[] = [];
  const ends = new Map<string, { end: number; name: string }>();
  let gone = 0;
  let line = offset;
  let row = 0;
  let nl = text.indexOf('\n');
  for (const hit of loadingTags(seen)) {
    if (hit.at < gone || inCode(hit.at)) continue;
    for (; nl !== -1 && nl < hit.at; nl = text.indexOf('\n', row)) {
      row = nl + 1;
      line++;
    }
    const tag = text.slice(hit.at, hit.at + hit.source.length) === hit.source ? hit.tag : undefined;
    const rewritten = tag === undefined ? null : parked(tag, hit.source, onRemoved);
    if (rewritten !== null) {
      // Keine Meldung hier: die Adresse steht noch im Baum, der Verbraucher nennt sie.
      edits.push({ at: hit.at, remove: hit.source.length, insert: rewritten });
      parkedRanges.push({ from: hit.at, to: hit.at + hit.source.length });
      continue;
    }
    const above = lines[line - offset - 1] ?? '';
    const place = { opens: hit.at === row && above.trim() === '', first: !htmlLines.has(line - 1) && hit.at - row < TAG_WINDOW && LINE_START.test(seen.slice(row, hit.at)), html: htmlLines.has(line), row };
    const less = soft && tag !== undefined && !unsure.has(line) ? softened(text, seen, hit.at, tag, hit.source, place, ends, onRemoved, onFrame) : null;
    if (less === 'strict') return null;
    if (less !== null) {
      const from = Math.max(less.from, gone);
      edits.push({ at: from, remove: less.to - from, insert: less.insert });
      parkedRanges.push({ from, to: less.to });
      gone = less.to;
      continue;
    }
    edits.push({ at: hit.at, remove: 1, insert: '&lt;' });
    onRemoved(firstUrl(hit.source));
  }
  let range = 0;
  const strip = (at: number): void => {
    while ((parkedRanges[range]?.to ?? Infinity) <= at) range++;
    if (inCode(at) || at >= (parkedRanges[range]?.from ?? Infinity)) return;
    edits.push({ at, remove: 1, insert: '' });
    onRemoved(firstUrl(text.slice(at, at + TAG_WINDOW * 16)));
  };
  for (const m of text.matchAll(new RegExp(String.raw`!(?=\[(?:[^\[\]\n]|\[[^\[\]\n]*\])*\]\(${VIDEO_HOST})`, 'gi'))) strip(m.index);
  if (labels.size > 0) {
    range = 0;
    for (const m of text.matchAll(/!(?=\[([^[\]\n]*)\](?:\[([^[\]\n]*)\]|(?![([])))/g)) {
      if (labels.has(normalizedLabel(m[2] || (m[1] ?? '')))) strip(m.index);
    }
  }
  let out = '';
  let done = 0;
  for (const e of edits.sort((a, b) => a.at - b.at)) {
    out += text.slice(done, e.at) + e.insert;
    done = e.at + e.remove;
  }
  return (out + text.slice(done)).split('\n');
}

/** Legt im Text still, was beim Zeichnen lädt (Schicht 1, siehe Kopf). `onRemoved` bekommt jede Adresse, die danach nirgends mehr steht; `onFormulas` läuft, wenn die Formeln der Notiz als Quelltext stehen bleiben, `onFrame` je Rahmen, der ein Link wurde. */
export function disarmCreationLoads(markdown: string, onRemoved: (ref: string) => void, onFormulas: () => void, onFrame: () => void = () => undefined): string {
  // Der schonende Weg gilt nur, wenn der strenge an seinem Ergebnis nichts mehr zu tun findet: Was wegfällt, kann Backticks mitnehmen und damit verschieben, was Code ist.
  const removed: string[] = [];
  let frames = 0;
  let text = disarmCreation(markdown, true, (ref) => { removed.push(ref); }, () => { frames++; });
  if (text !== null && disarmCreation(text, false, () => undefined, () => undefined) === text) {
    removed.forEach(onRemoved);
    for (let i = 0; i < frames; i++) onFrame();
  } else text = disarmCreation(markdown, false, onRemoved, onFrame);
  return disarmFormulas(text.split('\n'), onFormulas);
}

function disarmCreation(markdown: string, soft: false, onRemoved: (ref: string) => void, onFrame: () => void): string;
function disarmCreation(markdown: string, soft: boolean, onRemoved: (ref: string) => void, onFrame: () => void): string | null;
function disarmCreation(markdown: string, soft: boolean, onRemoved: (ref: string) => void, onFrame: () => void): string | null {
  const lines = markdown.split('\n');
  const kinds = codeLines(lines, markdown, onRemoved);
  // Referenz-Definitionen, die auf eine Video-Seite zeigen.
  const definition = new RegExp(String.raw`^(?:[ \t]*>)*[ \t]*\[([^\]\n]+)\]:${VIDEO_HOST}`, 'i');
  const labels = new Set<string>();
  for (const line of lines) {
    const label = definition.exec(line)?.[1];
    if (label !== undefined) labels.add(normalizedLabel(label));
  }
  // Neue Liste statt `splice(…, ...rows)`: die Argumentliste eines Aufrufs ist begrenzt (ab etwa 125.000 Zeilen ein Wurf).
  const out: string[] = [];
  for (let i = 0; i < lines.length;) {
    if (kinds.code.has(i)) {
      out.push(lines[i] ?? '');
      i++;
      continue;
    }
    let end = i;
    while (end < lines.length && !kinds.code.has(end)) end++;
    const rows = disarmProse(lines.slice(i, end), kinds, i, labels, soft, onRemoved, onFrame);
    if (rows === null) return null;
    for (const row of rows) out.push(row);
    i = end;
  }
  return out.join('\n');
}

/**
 * MathJax lädt aus der Formel selbst. Alles oder nichts, wie `safe-markdown`: gibt es einen Auslöser (dessen Urteil, an `$x$` abgelesen) und dazu `url()` oder `mmlToken`, wird jedes `$` zu `＄` (nur `\newcommand` & Co. kostet keine Formeln).
 * Code zählt nicht. Eine Code-Spanne hinter einer offenen Formel (ungerade Zahl von `$`- oder `$$`-Läufen im Absatz davor) ist keine.
 */
function disarmFormulas(lines: string[], onDisarmed: () => void): string {
  const { code } = codeLines([...lines], lines.join('\n'), () => {});
  let open = false;
  const parts = lines.map((line, i) => {
    if (code.has(i) || line.trim() === '') {
      open = false;
      return [{ text: line, code: code.has(i) }];
    }
    const out: { text: string; code: boolean }[] = [];
    let done = 0;
    for (const span of spansOf(line)) {
      const before = line.slice(done, span.start);
      for (let n = dollarRuns(before); n > 0; n--) open = !open;
      out.push({ text: before, code: false }, { text: line.slice(span.start, span.end), code: !open });
      done = span.end;
    }
    const tail = line.slice(done);
    for (let n = dollarRuns(tail); n > 0; n--) open = !open;
    out.push({ text: tail, code: false });
    return out;
  });
  const prose = parts.map((p) => p.filter((x) => !x.code).map((x) => x.text).join(' ')).join('\n').split('\u0000').join('');
  const loads = (/mmlToken/.test(prose) || cssRemote(prose)) && !neutralizeRemoteResources(`$x$\n\n${prose}`).startsWith('$');
  if (!loads || !prose.includes('$')) return lines.join('\n');
  onDisarmed();
  return parts.map((p) => p.map((x) => (x.code ? x.text : x.text.replace(/\$/g, '\uFF04'))).join('')).join('\n');
}

const PARKED_SLOTS: ReadonlyArray<readonly [selector: string, attr: 'src' | 'poster']> = [['img, video, audio, video source, audio source', 'src'], ['video', 'poster']];

/** Ein Pixel als Ersatzquelle eines Bildes: ohne Quelle meldet es nie `load`, und Obsidians Zeichner wartet bis zur Frist (gemessen 2026-12-23: `render.timeout` 10 s). */
export const BLANK_IMAGE = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

/** Ein Bild ohne eigene Quelle in einem `<picture>`, dessen Quellen alle aus dem Netz kommen: Die Adresse wandert an das Bild, es bekommt den Platzhalter. Sonst wartet Obsidian in einer eingebetteten Notiz auf das `load`
 *  eines Bildes, dem gerade die Quelle genommen wurde (gemessen 2026-12-24, Obsidian 1.16.2: 10 s bis zur Frist, ohne die Sperre nicht). */
function parkPictures(root: Element): void {
  const around = root.closest('picture');
  for (const picture of [...(around === null ? [] : [around]), ...Array.from(root.querySelectorAll('picture'))]) {
    const img = picture.querySelector('img');
    if (img === null || img.hasAttribute('src') || img.hasAttribute('srcset')) continue;
    const sources = Array.from(picture.querySelectorAll('source'));
    const sets = sources.map((s) => s.getAttribute('srcset') ?? s.getAttribute(`${PARKED_PREFIX}src`) ?? '').filter((set) => set.trim() !== '');
    const remotes = sets.map((set) => set.split(/[\s,]+/).find((t) => imageSourceKind(t) === 'remote'));
    const address = remotes[0];
    if (address === undefined || remotes.includes(undefined)) continue;
    for (const s of sources) { s.removeAttribute('srcset'); s.removeAttribute(`${PARKED_PREFIX}src`); }
    img.setAttribute(`${PARKED_PREFIX}src`, address);
    img.setAttribute('src', BLANK_IMAGE);
  }
}

/** Netz-Adressen der Medien unter `root` nach `data-okit-remote-*` legen, den Rest der Fernquellen entfernt das Kit. */
function blockRemote(root: Element, onRemoved: (ref: string) => void, onFrame: () => void): void {
  for (const [selector, attr] of PARKED_SLOTS) {
    for (const el of [root, ...Array.from(root.querySelectorAll(selector))]) {
      if (!el.matches(selector)) continue;
      const image = el.tagName === 'IMG';
      const set = image ? (el.getAttribute('srcset') ?? '') : '';
      const own = el.getAttribute(attr) ?? '';
      const value = imageSourceKind(own) === 'remote' ? own : (set.split(/[\s,]+/).find((t) => imageSourceKind(t) === 'remote') ?? '');
      if (value === '') continue;
      if (image && value !== own && own !== '' && own !== BLANK_IMAGE) {
        // Die eigene Quelle bleibt, nur die Auswahl aus dem Netz geht.
        el.removeAttribute('srcset');
        onRemoved(value);
        continue;
      }
      el.setAttribute(`${PARKED_PREFIX}${attr}`, value);
      if (image) {
        el.removeAttribute('srcset');
        el.setAttribute('src', BLANK_IMAGE);
      } else el.removeAttribute(attr);
    }
  }
  parkPictures(root);
  for (const r of neutralizeRemoteResourcesInTree(root).removed) {
    onRemoved(r.ref);
    if (r.tag === 'iframe') onFrame();
  }
}

/** Die geparkte Netz-Adresse eines Mediums (`null` ohne); das Merk-Attribut ist danach weg. */
export function takeParkedAddress(el: Element, attr: "src" | "poster" = "src"): string | null {
  const parked = el.getAttribute(`${PARKED_PREFIX}${attr}`);
  el.removeAttribute(`${PARKED_PREFIX}${attr}`);
  return parked;
}

export interface DiagramGuard {
  /** So viele Diagramme zeichnet Obsidian in der Notiz selbst, ohne die eingebetteten; `null`, solange der Baum nicht steht. */
  drawable(): number | null;
  stop(): void;
}

/**
 * Schicht 1 für Diagramme, am gebauten Baum: Ein Diagramm lädt schon beim Zeichnen, außerhalb jedes Baums, den {@link watchRemote} sieht. Obsidian zeichnet jedes `code.language-mermaid` (gelesen an 1.12.4 und 1.16.2), gleich woher es stammt.
 * Dieser Nachbearbeiter läuft davor, auch in eingebetteten Notizen, und macht aus einem, das laden könnte, einen Codeblock.
 * Nachbearbeiter gelten für die ganze App: Ein Element, das schon anderswo im Dokument hängt, bleibt unberührt. Ein Stück, das noch nirgends hängt, zählt mit:
 * Obsidian bearbeitet jeden neuen Abschnitt einer Einbettung, bevor er in den Baum kommt. Zeichnet es währenddessen eine offene Notiz neu, steht dort ein ladendes Diagramm bis zum nächsten Zeichnen als Code.
 */
export function holdDiagrams(host: HTMLElement, onRemoved: (ref: string) => void): DiagramGuard {
  let left: number | null = null;
  const first: MarkdownPostProcessor = (el) => {
    if (el !== host && el.isConnected && !host.contains(el)) return;
    let kept = 0;
    for (const code of Array.from(el.querySelectorAll("code.language-mermaid"))) {
      const source = code.textContent ?? "";
      if (!mermaidLoadsRemote(source)) { kept++; continue; }
      code.classList.replace("language-mermaid", "language-text");
      onRemoved(firstUrl(source));
    }
    if (el === host) left = kept;
  };
  MarkdownPreviewRenderer.registerPostProcessor(first, Number.NEGATIVE_INFINITY);
  return { drawable: () => left, stop: () => { MarkdownPreviewRenderer.unregisterPostProcessor(first); } };
}

/** Schicht 2: nimmt unter `host` jede Netz-Adresse weg, sobald sie dort steht, auch eine später gesetzte. Die Rückgabe meldet den Beobachter ab. */
export function watchRemote(host: HTMLElement, onRemoved: (ref: string) => void, onFrame: () => void = () => undefined): () => void {
  const clean = (el: Element): void => {
    try {
      blockRemote(el, onRemoved, onFrame);
    } catch {
      // Lieber ein fehlender Block als eine Anfrage; der Host selbst bleibt, leer.
      if (el === host) host.replaceChildren();
      else el.remove();
    }
  };
  const Observer = (host.ownerDocument.defaultView as unknown as { MutationObserver: typeof MutationObserver }).MutationObserver;
  const obs = new Observer((records) => {
    const targets = new Set<Element>();
    for (const r of records) {
      const el = r.target.nodeType === 1 ? (r.target as Element) : r.target.parentElement;
      if (el !== null) targets.add(el);
    }
    for (const el of targets) clean(el);
  });
  obs.observe(host, { childList: true, subtree: true, attributes: true, characterData: true });
  return () => { obs.disconnect(); };
}
