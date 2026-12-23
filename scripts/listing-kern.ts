/**
 * Der reine Teil von `listing.ts`: die exportierte .epub lesen, ihre Reihenfolge pruefen und eine Seite daraus fuer die Aufnahme zusammensetzen.
 * Ohne Obsidian und ohne Node, getestet in `tests/listing.test.ts` gegen eine Datei aus `buildEpub`.
 */

/** Groesstes Fenster des Clips in clipwerk (`docs/reference/plugin-stuecke.md` § clip) und kleinste Schrift darin. */
export const CLIP_FENSTER = { breite: 1728, hoehe: 688, schrift: 26 } as const;

/** Eintraege eines ZIP ohne Kompression (so schreibt das Plugin), gelesen ueber das zentrale Verzeichnis. */
export function zipLesen(bytes: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let ende = bytes.length - 22;
  while (ende >= 0 && v.getUint32(ende, true) !== 0x06054b50) ende--;
  if (ende < 0) throw new Error("keine ZIP-Datei: Ende des zentralen Verzeichnisses fehlt");
  const anzahl = v.getUint16(ende + 10, true);
  let p = v.getUint32(ende + 16, true);
  const eintraege = new Map<string, Uint8Array>();
  for (let i = 0; i < anzahl; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error("zentrales Verzeichnis beschaedigt");
    if (v.getUint16(p + 10, true) !== 0) throw new Error("komprimierter Eintrag, erwartet ist ein ZIP ohne Kompression");
    const groesse = v.getUint32(p + 24, true);
    const nameLaenge = v.getUint16(p + 28, true);
    const lokal = v.getUint32(p + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + nameLaenge));
    const start = lokal + 30 + v.getUint16(lokal + 26, true) + v.getUint16(lokal + 28, true);
    eintraege.set(name, bytes.subarray(start, start + groesse));
    p += 46 + nameLaenge + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
  }
  return eintraege;
}

export function eintragText(zip: Map<string, Uint8Array>, name: string): string {
  const daten = zip.get(name);
  if (!daten) throw new Error(`in der .epub fehlt ${name}`);
  return new TextDecoder().decode(daten);
}

const entschluesselt = (s: string): string =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&");

/** Die Titel des Inhaltsverzeichnisses (`nav.xhtml`) in ihrer Reihenfolge. */
export function navTitel(zip: Map<string, Uint8Array>): string[] {
  return [...eintragText(zip, "OEBPS/nav.xhtml").matchAll(/<a href="chapter-\d+\.xhtml">([^<]*)<\/a>/g)].map((m) => entschluesselt(m[1] ?? ""));
}

/** Die Ziele der Zeilen, die nur aus einem Embed bestehen, in ihrer Reihenfolge. */
export function einbettungen(notiz: string): string[] {
  return notiz.split(/\r?\n/).flatMap((zeile) => /^!\[\[([^\]]+)\]\]$/.exec(zeile.trim())?.[1] ?? []);
}

/** Wirft, wenn eine der genannten Reihenfolgen nicht genau die erwartete ist. */
export function pruefeReihenfolge(soll: readonly string[], ist: Record<string, readonly string[]>): void {
  const falsch = Object.entries(ist).filter(([, werte]) => JSON.stringify(werte) !== JSON.stringify(soll));
  if (falsch.length > 0) throw new Error(`Reihenfolge stimmt nicht, erwartet ${soll.join(", ")}; ${falsch.map(([wo, w]) => `${wo}: ${w.join(", ") || "leer"}`).join("; ")}`);
}

function base64(daten: Uint8Array): string {
  let s = "";
  for (const b of daten) s += String.fromCharCode(b);
  return btoa(s);
}

const BILDTYPEN: Record<string, string> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp" };

/**
 * Eine XHTML-Seite der .epub als ein Dokument fuer den Browser: ihr eigenes `book.css` und ihre Bilder werden eingesetzt, sonst aendert sich nichts.
 * Davor steht nur die Grundschriftgroesse, die in einem Lesegeraet der Leser waehlt; alles aus `book.css` geht ihr vor.
 */
export function seiteAusEpub(zip: Map<string, Uint8Array>, datei: string, schriftPx: number): string {
  const verweis = /<link rel="stylesheet"[^>]*href="styles\/book\.css"[^>]*\/>/;
  let html = eintragText(zip, `OEBPS/${datei}`);
  if (!verweis.test(html)) throw new Error(`${datei} verweist nicht auf styles/book.css`);
  const css = eintragText(zip, "OEBPS/styles/book.css");
  html = html.replace(verweis, () => `<style>html { font-size: ${schriftPx}px; }</style><style><![CDATA[\n${css}\n]]></style>`);
  for (const [name, daten] of zip) {
    const typ = BILDTYPEN[name.slice(name.lastIndexOf(".") + 1).toLowerCase()];
    if (!typ || !name.startsWith("OEBPS/")) continue;
    html = html.split(`src="${name.slice("OEBPS/".length)}"`).join(`src="data:${typ};base64,${base64(daten)}"`);
  }
  return html;
}

/** Wie gross eine Schrift von `schriftBildPx` (Bildpixel) im Fenster des Clips wird, wenn die Sequenzbilder `breite` x `hoehe` messen. */
export function schriftImClip(schriftBildPx: number, breite: number, hoehe: number): number {
  return schriftBildPx * Math.min(CLIP_FENSTER.breite / breite, CLIP_FENSTER.hoehe / hoehe);
}
