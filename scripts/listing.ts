/**
 * Aufnahmen fuer die Store-Bilder und den README-Clip: dunkel, am Desktop mit 150 % Zoom, am Telefon in der Mobil-Emulation.
 * Die README-Bilder bleiben bei `shots.ts`. Vertrag: `docs/images/README.md` § Store listing.
 * Gemeinsame Schritte (dunkel, Fenstermass, Herkunft, Bild samt JSON, Sequenz): `tools/obsidian-cdp/` im Dach.
 *
 * ```bash
 * npm run build && npm run shots -- --setup
 * # Zweitinstanz mit eigenem Profil und Port starten, Lock holen (Kopf von `shots.ts`), Arbeitsbaum committet
 * npm run listing -- --port <port> [--only ergebnis,umsortieren-export]
 * ```
 *
 * Jede Buchseite im Bild stammt aus der .epub, die derselbe Lauf unmittelbar davor exportiert hat. Ein Motiv, dessen Text, Datei
 * oder Reihenfolge nicht stimmt, ist rot und schreibt kein Bild.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { argv, cwd, exit } from "node:process";

import { type Cdp, attachTo, bereiteInstanzVor, closeExtraLeaves, openExisting, requireUntil, requireVisible } from "../../../tools/obsidian-cdp/cdp.js";
import { mobilAus, mobilEin } from "../../../tools/obsidian-cdp/chat-layout.js";
import { bereichSetzen, dunkelBereit, herkunftAus, nimmMotiv, sequenzSchrift, type Herkunft, type Motiv } from "../../../tools/obsidian-cdp/listing.js";
import type { Schritt } from "../../../tools/obsidian-cdp/sequenz.js";
import { aufnehmen, ergebnisSchreiben } from "../../../tools/obsidian-cdp/sequenz-aufnahme.js";
import type { Rect } from "../../../tools/obsidian-cdp/shot.js";
import { requireEigenerBuild, stagingVaultDir } from "../../../tools/obsidian-cdp/vault.js";
import { CLIP_FENSTER, eintragText, einbettungen, navTitel, pruefeReihenfolge, schriftImClip, seiteAusEpub, zipLesen } from "./listing-kern.js";

const REPO_NAME = "epub-exporter";
const PLUGIN_ID = "epub-exporter";
const OUT_DIR = "out/listing";
const FIXTURE = "docs/images/fixture/listing";

const BUCH = "Salt Marsh.md";
const EPUB = "Salt Marsh.epub";
const EINZELNOTIZ = "Trip Notes.md";
const DIAGRAMM = "Tide Chart.md";
const ORDNER = "Field Notes";
const VORHER = ["Tide Line", "Grey Weather", "The Heron", "Low Water"];
/** Nach einem `Alt+↓` auf dem zweiten Kapitel. */
const NACHHER = ["Tide Line", "The Heron", "Grey Weather", "Low Water"];
const EIGENES_CSS = "body { background: #fbf3df; color: #35291f; }\nh2 { color: #8a3b12; border-bottom: 2px solid #8a3b12; }";

const TITEL = "Salt Marsh";
const AUTOR = "Robin Fen";

const ZOOM = 1.5;
const SEITENLEISTE = 290;
/** Der Ausschnitt der Sequenz beginnt um so viel hoeher, damit Obsidians Hinweis ganz im Bild steht. */
const HINWEIS_HOEHER = 24;
/** Iphone Pro Max, wie bei den Schwester-Plugins. */
const TELEFON: Rect = { x: 0, y: 0, width: 440, height: 956 };
const SEQUENZ = { name: "umsortieren-export", breite: 800, hoehe: 330, dichte: 2 };
const APP_EINSTELLUNGEN = ["showRibbon", "readableLineLength", "showInlineTitle", "showViewHeader", "livePreview"];

const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const q = (wert: unknown): string => JSON.stringify(wert);
const PLUGIN = `app.plugins.plugins[${q(PLUGIN_ID)}]`;
const flag = (name: string): string | undefined => {
  const i = argv.indexOf(name);
  return i >= 0 ? argv[i + 1] : undefined;
};

// ---------------------------------------------------------------------------
// Vault: Beispieldateien anlegen und wieder entfernen
// ---------------------------------------------------------------------------

/** Alle Dateien und Ordner unter `wurzel`, relativ, ohne `.obsidian` und Papierkorb. */
function bestand(wurzel: string): string[] {
  return (readdirSync(wurzel, { recursive: true }) as string[]).filter((p) => !p.startsWith(".obsidian") && !p.startsWith(".trash")).sort();
}

const fixtureDateien = (): string[] => bestand(join(cwd(), FIXTURE)).filter((p) => p.endsWith(".md"));
const fixtureText = (pfad: string): string => readFileSync(join(cwd(), FIXTURE, pfad), "utf-8");

async function beispieleAnlegen(cdp: Cdp): Promise<void> {
  for (const pfad of fixtureDateien()) {
    const teile = pfad.split("/").slice(0, -1);
    const ordner = teile.map((_, i) => teile.slice(0, i + 1).join("/"));
    await cdp.evaluate(`
      for (const o of ${q(ordner)}) if (!app.vault.getAbstractFileByPath(o)) await app.vault.createFolder(o);
      if (app.vault.getAbstractFileByPath(${q(pfad)})) throw new Error(${q(`${pfad} steht schon im Vault: erst npm run shots -- --setup`)});
      await app.vault.create(${q(pfad)}, ${q(fixtureText(pfad))});
      return true;
    `);
  }
  await sleep(800);
}

async function epubsEntfernen(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`
    for (const f of (await app.vault.adapter.list("/")).files) if (f.endsWith(".epub")) await app.vault.adapter.remove(f);
    return true;
  `);
}

async function beispieleEntfernen(cdp: Cdp): Promise<void> {
  const wurzeln = [...new Set(fixtureDateien().map((p) => p.split("/")[0] as string))];
  await cdp.evaluate(`
    for (const p of ${q(wurzeln)}) { const f = app.vault.getAbstractFileByPath(p); if (f) await app.vault.delete(f, true); }
    return true;
  `);
  await epubsEntfernen(cdp);
}

/** Der Zustand vor jedem Motiv: keine Seite ueber dem Fenster, keine Hinweise, keine Ordnerwahl, Buch-Notiz wie angelegt, keine .epub. */
async function zuruecksetzen(cdp: Cdp, eigenesCss: string): Promise<void> {
  await cdp.evaluate(`
    document.getElementById("listing-seite")?.remove();
    document.querySelectorAll(".notice").forEach((n) => n.remove());
    const p = ${PLUGIN};
    p.folderSelection = null;
    p.settings.customCss = ${q(eigenesCss)};
    await p.saveSettings();
    const buch = app.vault.getAbstractFileByPath(${q(BUCH)});
    await app.vault.modify(buch, ${q(fixtureText(BUCH))});
    await new Promise((r) => setTimeout(r, 500));
    return true;
  `);
  await epubsEntfernen(cdp);
}

// ---------------------------------------------------------------------------
// Fenster
// ---------------------------------------------------------------------------

/** Dunkel wie im Dach, aber die Hinweise bleiben an ihrem Platz: im Clip gehoeren sie zum Export. */
async function bereit(cdp: Cdp, zoom: number): Promise<void> {
  await cdp.evaluate(`
    for (const [k, v] of ${q(APP_EINSTELLUNGEN.map((k) => [k, false]))}) app.vault.setConfig(k, v);
    return true;
  `);
  await closeExtraLeaves(cdp).catch(() => undefined);
  await dunkelBereit(cdp, { zoom });
  await cdp.evaluate(`document.getElementById("listing-ohne-rand").textContent = ".status-bar, .tooltip { display: none !important }"; return true;`);
}

/** Die Buch- oder Notizansicht vorn; `bereichSetzen` misst das aktive Blatt. */
async function hauptblattAktiv(cdp: Cdp): Promise<void> {
  await cdp.evaluate(`app.workspace.setActiveLeaf(app.workspace.getMostRecentLeaf(app.workspace.rootSplit), { focus: true }); return true;`);
}

/** Nur das Blatt, ohne Seitenleiste. */
async function blatt(cdp: Cdp, datei: string, breite: number, hoehe: number): Promise<Rect> {
  await cdp.evaluate(`app.workspace.rightSplit.collapse(); return true;`);
  if (!(await openExisting(cdp, datei, "source"))) throw new Error(`${datei} liess sich nicht oeffnen`);
  return bereichSetzen(cdp, breite, hoehe);
}

/** Notiz und Seitenleiste des Plugins nebeneinander; der Ausschnitt ist `breite` x `hoehe` CSS-Pixel. */
async function mitSeitenleiste(cdp: Cdp, datei: string, breite: number, hoehe: number): Promise<Rect> {
  if (!(await openExisting(cdp, datei, "source"))) throw new Error(`${datei} liess sich nicht oeffnen`);
  await cdp.evaluate(`
    await ${PLUGIN}.openHub();
    app.workspace.rightSplit.expand();
    app.workspace.rightSplit.setSize(${SEITENLEISTE});
    await new Promise((r) => setTimeout(r, 600));
    return true;
  `);
  await requireUntil(cdp, `!!document.querySelector(".epub-exporter-sidebar .epub-sb-header")`, "Seitenleiste erschien nicht");
  const messen = (): Promise<Rect & { haupt: number }> => cdp.evaluate(`
    const h = app.workspace.getMostRecentLeaf(app.workspace.rootSplit).view.contentEl.getBoundingClientRect();
    const s = app.workspace.getLeavesOfType("epub-exporter-hub")[0].view.containerEl.getBoundingClientRect();
    return { x: h.x, y: h.y, width: s.right - h.x, height: h.height, haupt: h.width };
  `);
  await hauptblattAktiv(cdp);
  const vorher = await messen();
  await bereichSetzen(cdp, Math.round(breite - (vorher.width - vorher.haupt)), hoehe);
  const box = await messen();
  if (Math.abs(box.width - breite) > 3 || Math.abs(box.height - hoehe) > 3) throw new Error(`Ausschnitt ${Math.round(box.width)} × ${Math.round(box.height)} statt ${breite} × ${hoehe}`);
  return { x: box.x, y: box.y, width: box.width, height: box.height };
}

/** Am Telefon liegt die Seitenleiste als Schublade ueber der Notiz. */
async function schublade(cdp: Cdp, datei: string): Promise<Rect> {
  await cdp.evaluate(`app.workspace.rightSplit.collapse(); return true;`);
  if (!(await openExisting(cdp, datei, "source"))) throw new Error(`${datei} liess sich nicht oeffnen`);
  await cdp.evaluate(`await ${PLUGIN}.openHub(); app.workspace.rightSplit.expand(); await new Promise((r) => setTimeout(r, 900)); return true;`);
  await requireUntil(cdp, `(() => { const r = document.querySelector(".epub-exporter-sidebar .epub-sb-header")?.getBoundingClientRect(); return !!r && r.width > 1 && r.left >= 0 && r.right <= window.innerWidth + 1; })()`, "Schublade mit der Seitenleiste ist nicht offen");
  return TELEFON;
}

/** Jedes genannte Element steht sichtbar und ganz im Ausschnitt. */
async function imAusschnitt(cdp: Cdp, box: Rect, selektoren: string[]): Promise<void> {
  for (const s of selektoren) {
    const ok = await cdp.evaluate<boolean>(`
      return [...document.querySelectorAll(${q(s)})].some((e) => { const r = e.getBoundingClientRect();
        return r.width > 1 && r.height > 1 && r.left >= ${box.x - 1} && r.right <= ${box.x + box.width + 1} && r.top >= ${box.y - 1} && r.bottom <= ${box.y + box.height + 1}; });
    `);
    if (!ok) throw new Error(`${s} steht nicht ganz im Ausschnitt`);
  }
}

// ---------------------------------------------------------------------------
// Handlungen und Pruefungen
// ---------------------------------------------------------------------------

const texte = (cdp: Cdp, selektor: string): Promise<string[]> =>
  cdp.evaluate<string[]>(`return [...document.querySelectorAll(${q(selektor)})].filter((e) => e.getBoundingClientRect().width > 1).map((e) => e.textContent.trim());`);
const kapitelliste = (cdp: Cdp): Promise<string[]> => texte(cdp, ".epub-sb-chapter-title");

/** Echter Tastendruck `Alt+↓` auf dem zweiten Kapitel; wartet, bis Liste und Notiz die neue Reihenfolge tragen. */
async function kapitelNachUnten(cdp: Cdp): Promise<void> {
  const taste = { key: "ArrowDown", code: "ArrowDown", windowsVirtualKeyCode: 40, modifiers: 1 };
  await cdp.send("Input.dispatchKeyEvent", { type: "rawKeyDown", ...taste });
  await cdp.send("Input.dispatchKeyEvent", { type: "keyUp", ...taste });
  for (let i = 0; i < 40; i++) {
    await sleep(100);
    const notiz = einbettungen(await cdp.evaluate<string>(`return document.querySelector(".workspace-split.mod-root .cm-content")?.innerText ?? "";`));
    if (q(await kapitelliste(cdp)) === q(NACHHER) && q(notiz) === q(NACHHER)) return;
  }
  throw new Error("Alt+↓ hat Liste und Notiz nicht umsortiert");
}

async function zweitesKapitelFokussieren(cdp: Cdp): Promise<void> {
  pruefeReihenfolge(VORHER, { Liste: await kapitelliste(cdp) });
  const ok = await cdp.evaluate<boolean>(`const li = document.querySelectorAll(".epub-sb-chapter")[1]; li?.focus(); return document.activeElement === li;`);
  if (!ok) throw new Error("das zweite Kapitel nimmt keinen Fokus");
}

interface Export { datei: string; zip: Map<string, Uint8Array>; wartezeit_ms: number }

/** Klick auf den Knopf der Seitenleiste und die Uhr starten; der Hinweis „saved“ haelt sie an. */
async function exportKlicken(cdp: Cdp): Promise<void> {
  const ok = await cdp.evaluate<boolean>(`
    const knopf = [...document.querySelectorAll(".epub-sb-action-export")].find((e) => e.getBoundingClientRect().height > 1);
    if (!knopf) return false;
    const lauf = window.__listing = { start: performance.now(), ende: null };
    const wache = new MutationObserver(() => {
      if ([...document.querySelectorAll(".notice")].some((n) => n.textContent.includes("EPUB saved to"))) { lauf.ende = performance.now(); wache.disconnect(); }
    });
    wache.observe(document.body, { childList: true, subtree: true });
    knopf.click();
    return true;
  `);
  if (!ok) throw new Error("kein sichtbarer Knopf zum Exportieren");
}

/** Auf den Hinweis mit genau diesem Dateinamen warten und die eben geschriebene Datei lesen. */
async function exportAbwarten(cdp: Cdp, datei: string, seit: number): Promise<Export> {
  const meldung = `EPUB saved to ${datei}.`;
  await requireUntil(cdp, `[...document.querySelectorAll(".notice")].some((n) => n.textContent.trim() === ${q(meldung)})`, `Hinweis „${meldung}“ kam nicht`, 30_000, 100);
  const pfad = join(stagingVaultDir(REPO_NAME), datei);
  if (!existsSync(pfad) || statSync(pfad).mtimeMs < seit - 1000) throw new Error(`${datei} wurde in diesem Lauf nicht geschrieben`);
  const wartezeit = await cdp.evaluate<number | null>(`const l = window.__listing; return l && l.ende !== null ? Math.round(l.ende - l.start) : null;`);
  if (wartezeit === null) throw new Error("Wartezeit nicht gemessen");
  return { datei, zip: zipLesen(new Uint8Array(readFileSync(pfad))), wartezeit_ms: wartezeit };
}

async function exportieren(cdp: Cdp, datei: string): Promise<Export> {
  const seit = Date.now();
  await exportKlicken(cdp);
  return exportAbwarten(cdp, datei, seit);
}

/** Das Buch aus der Seitenleiste exportieren; rot, wenn das Inhaltsverzeichnis der Datei nicht der Liste entspricht. */
async function buchExportieren(cdp: Cdp, soll: readonly string[]): Promise<Export> {
  const liste = await kapitelliste(cdp);
  const e = await exportieren(cdp, EPUB);
  pruefeReihenfolge(soll, { "Liste im Panel": liste, "nav.xhtml": navTitel(e.zip) });
  return e;
}

/**
 * Eine Seite der exportierten Datei ueber das Fenster legen, in einem eigenen Dokument ohne die Stile von Obsidian. `kopf` ist die Zeile
 * darueber (im Clip der Dateiname). Wirft, wenn die Seite nicht geparst wird, ein Bild fehlt oder `erwartet` nicht darauf steht.
 */
async function seiteZeigen(cdp: Cdp, e: Export, seite: string, box: Rect, o: { schriftPx: number; erwartet: string[]; kopf?: string }): Promise<void> {
  const html = seiteAusEpub(e.zip, seite, o.schriftPx);
  const befund = await cdp.evaluate<{ fehler: string | null; schrift: number }>(`
    document.getElementById("listing-seite")?.remove();
    const rahmen = document.createElement("div");
    rahmen.id = "listing-seite";
    rahmen.style.cssText = "position:fixed;z-index:100000;display:flex;flex-direction:column;background:#fff;left:${box.x}px;top:${box.y}px;width:${box.width}px;height:${box.height}px";
    const kopf = ${q(o.kopf ?? "")};
    if (kopf) {
      const zeile = document.createElement("div");
      zeile.textContent = kopf;
      zeile.style.cssText = "flex:none;padding:8px 16px;background:#262626;color:#f2f2f2;font:600 16px var(--font-interface, sans-serif)";
      rahmen.appendChild(zeile);
    }
    const f = document.createElement("iframe");
    f.style.cssText = "flex:1;width:100%;border:0;background:#fff;color-scheme:light";
    const url = URL.createObjectURL(new Blob([${q(html)}], { type: "application/xhtml+xml" }));
    const geladen = new Promise((r) => { f.onload = r; setTimeout(r, 5000); });
    f.src = url;
    rahmen.appendChild(f);
    document.body.appendChild(rahmen);
    await geladen;
    await new Promise((r) => setTimeout(r, 500));
    URL.revokeObjectURL(url);
    const d = f.contentDocument;
    if (!d || !d.body || d.getElementsByTagName("parsererror").length) return { fehler: "die Seite wurde nicht geparst", schrift: 0 };
    if ([...d.images].some((i) => !i.complete || i.naturalWidth === 0)) return { fehler: "ein Bild der Seite fehlt", schrift: 0 };
    const fehlt = ${q(o.erwartet)}.filter((t) => !d.body.textContent.includes(t));
    if (fehlt.length) return { fehler: "auf der Seite fehlt: " + fehlt.join(", "), schrift: 0 };
    if (d.documentElement.scrollWidth > f.clientWidth + 1) return { fehler: "die Seite ist breiter als der Ausschnitt", schrift: 0 };
    if (d.documentElement.scrollHeight > f.clientHeight + 1) return { fehler: "die Seite ist hoeher als der Ausschnitt", schrift: 0 };
    const schrift = parseFloat(f.contentWindow.getComputedStyle(d.querySelector("li") ?? d.querySelector("p") ?? d.body).fontSize);
    // \`schriftAn\` sieht nicht in den Rahmen: die gemessene Groesse steht deshalb unsichtbar daneben.
    const probe = document.createElement("span");
    probe.className = "listing-schrift";
    probe.textContent = "x";
    probe.style.cssText = "position:absolute;left:0;top:0;color:transparent;font-size:" + schrift + "px";
    rahmen.appendChild(probe);
    return { fehler: null, schrift };
  `);
  if (befund.fehler) throw new Error(`${e.datei}, ${seite}: ${befund.fehler}`);
}

// ---------------------------------------------------------------------------
// Motive
// ---------------------------------------------------------------------------

const LISTE = ".epub-sb-chapter-title";
const KNOPF = ".epub-sb-action-export";
const SEITENSCHRIFT = ".listing-schrift";

/** Die Flaeche, ueber der eine Buchseite liegt. */
async function seitenflaeche(cdp: Cdp, mobil: boolean, breite: number, hoehe: number): Promise<Rect> {
  return mobil ? TELEFON : blatt(cdp, BUCH, breite, hoehe);
}

/** Panel zur Notiz, am Desktop daneben, am Telefon als Schublade. */
const panel = (cdp: Cdp, mobil: boolean, datei: string, hoehe = 520): Promise<Rect> =>
  mobil ? schublade(cdp, datei) : mitSeitenleiste(cdp, datei, 540, hoehe);

/** Exportieren braucht das Panel; fuer eine Buchseite wird es danach wieder geschlossen. */
async function exportUndSeite(cdp: Cdp, mobil: boolean, o: { notiz: string; datei: string; seite: string; erwartet: string[] }): Promise<Rect> {
  await panel(cdp, mobil, o.notiz);
  const e = o.notiz === BUCH ? await buchExportieren(cdp, VORHER) : await exportieren(cdp, o.datei);
  await cdp.evaluate(`document.querySelectorAll(".notice").forEach((n) => n.remove()); app.workspace.rightSplit.collapse(); return true;`);
  const box = await seitenflaeche(cdp, mobil, 360, 340);
  await seiteZeigen(cdp, e, o.seite, box, { schriftPx: mobil ? 24 : 18, erwartet: o.erwartet });
  return box;
}

interface Vorlage { name: string; desktop: string; mobil: string; lauf: (cdp: Cdp, mobil: boolean) => Promise<Rect>; nur?: "desktop" }

const VORLAGEN: Vorlage[] = [
  {
    name: "ergebnis", desktop: LISTE, mobil: LISTE,
    async lauf(cdp, mobil) {
      const box = await panel(cdp, mobil, BUCH);
      await buchExportieren(cdp, VORHER);
      // Der Hinweis steht oben rechts ueber der Kapitelliste: aufgenommen wird, sobald er von selbst gegangen ist.
      await requireUntil(cdp, `document.querySelectorAll(".notice").length === 0`, "der Hinweis ging nicht von selbst", 30_000);
      await imAusschnitt(cdp, box, [".epub-sb-chapters", KNOPF]);
      return box;
    },
  },
  {
    name: "vorher", desktop: ".cm-content .cm-line", mobil: ".cm-content .cm-line",
    async lauf(cdp, mobil) {
      const box = mobil ? TELEFON : await blatt(cdp, BUCH, 360, 300);
      if (mobil) {
        await cdp.evaluate(`app.workspace.rightSplit.collapse(); return true;`);
        if (!(await openExisting(cdp, BUCH, "source"))) throw new Error("Buch-Notiz liess sich nicht oeffnen");
      }
      pruefeReihenfolge(VORHER, { "Notiz im Bild": einbettungen(await cdp.evaluate<string>(`return document.querySelector(".workspace-split.mod-root .cm-content")?.innerText ?? "";`)) });
      return box;
    },
  },
  {
    name: "nachher", desktop: SEITENSCHRIFT, mobil: SEITENSCHRIFT,
    lauf: (cdp, mobil) => exportUndSeite(cdp, mobil, { notiz: BUCH, datei: EPUB, seite: "nav.xhtml", erwartet: ["Contents", ...VORHER] }),
  },
  {
    // Am Telefon gibt es kein Umsortieren: dort zeigt das Bild den Knopf, und es duerfen keine Griffe zu sehen sein.
    name: "bedienung", desktop: LISTE, mobil: KNOPF,
    async lauf(cdp, mobil) {
      const box = await panel(cdp, mobil, BUCH);
      if (mobil) {
        if ((await cdp.evaluate<number>(`return document.querySelectorAll(".epub-sb-chapter-grip").length;`)) !== 0) throw new Error("am Telefon stehen Griffe zum Ziehen");
      } else {
        await zweitesKapitelFokussieren(cdp);
        await kapitelNachUnten(cdp);
      }
      await imAusschnitt(cdp, box, [".epub-sb-chapters", KNOPF]);
      return box;
    },
  },
  {
    name: "einzelnotiz", desktop: KNOPF, mobil: KNOPF,
    async lauf(cdp, mobil) {
      const box = await panel(cdp, mobil, EINZELNOTIZ, 420);
      await requireUntil(cdp, `document.querySelector(${q(KNOPF)})?.textContent === "Export note as EPUB"`, "Panel zeigt nicht den Notiz-Kontext");
      await imAusschnitt(cdp, box, [KNOPF]);
      return box;
    },
  },
  {
    name: "ordner", desktop: ".epub-sb-row-title", mobil: ".epub-sb-row-title",
    async lauf(cdp, mobil) {
      const box = await panel(cdp, mobil, BUCH);
      await cdp.evaluate(`const p = ${PLUGIN}; p.folderSelection = ${q(ORDNER)}; await p.refreshHub(); await new Promise((r) => setTimeout(r, 500)); return true;`);
      const zeilen = await texte(cdp, ".epub-sb-row-title");
      const fehlt = ["Arrival", "Coast", "Dunes", "Tides", "Departure"].filter((t) => !zeilen.includes(t));
      if (fehlt.length > 0) throw new Error(`im Ordnerbaum fehlt: ${fehlt.join(", ")}`);
      await imAusschnitt(cdp, box, [".epub-sb-tree", KNOPF]);
      return box;
    },
  },
  {
    name: "mermaid", desktop: SEITENSCHRIFT, mobil: SEITENSCHRIFT,
    async lauf(cdp, mobil) {
      const box = await exportUndSeite(cdp, mobil, { notiz: DIAGRAMM, datei: "Tide Chart.epub", seite: "chapter-01.xhtml", erwartet: ["Tide Chart"] });
      const bilder = await cdp.evaluate<number>(`return document.querySelector("#listing-seite iframe").contentDocument.images.length;`);
      if (bilder !== 1) throw new Error(`das Diagramm steht nicht als Bild in der Datei (${bilder} Bilder)`);
      return box;
    },
  },
  {
    name: "eigener-look", desktop: SEITENSCHRIFT, mobil: SEITENSCHRIFT, nur: "desktop",
    async lauf(cdp, mobil) {
      await cdp.evaluate(`const p = ${PLUGIN}; p.settings.customCss = ${q(EIGENES_CSS)}; await p.saveSettings(); return true;`);
      const box = await exportUndSeite(cdp, mobil, { notiz: BUCH, datei: EPUB, seite: "chapter-01.xhtml", erwartet: ["Tide Line"] });
      const farbe = await cdp.evaluate<string>(`const f = document.querySelector("#listing-seite iframe"); return f.contentWindow.getComputedStyle(f.contentDocument.body).backgroundColor;`);
      if (farbe !== "rgb(251, 243, 223)") throw new Error(`das eigene CSS wirkt nicht auf der Seite (Grund ${farbe})`);
      return box;
    },
  },
  {
    // Das eingebaute Buch-CSS, als Gegenstueck zu `eigener-look`: dieselbe Seite ohne eigenes CSS.
    name: "buch-look", desktop: SEITENSCHRIFT, mobil: SEITENSCHRIFT, nur: "desktop",
    async lauf(cdp, mobil) {
      await cdp.evaluate(`const p = ${PLUGIN}; p.settings.customCss = ""; p.settings.theme = "book"; await p.saveSettings(); return true;`);
      const box = await exportUndSeite(cdp, mobil, { notiz: BUCH, datei: EPUB, seite: "chapter-01.xhtml", erwartet: ["Tide Line"] });
      const farbe = await cdp.evaluate<string>(`const f = document.querySelector("#listing-seite iframe"); return f.contentWindow.getComputedStyle(f.contentDocument.body).backgroundColor;`);
      if (farbe === "rgb(251, 243, 223)") throw new Error("auf der Seite liegt noch das eigene CSS");
      return box;
    },
  },
  {
    // "Edit metadata" legt die Felder in der Buch-Notiz an; Titel und Autor werden wie von Hand eingetragen (erfunden) und in der .epub belegt.
    name: "metadaten", desktop: ".cm-content .cm-line", mobil: ".cm-content .cm-line",
    async lauf(cdp, mobil) {
      await panel(cdp, mobil, BUCH);
      await cdp.evaluate(`document.querySelector(".epub-sb-action-meta").click(); return true;`);
      const felder = `app.metadataCache.getFileCache(app.vault.getAbstractFileByPath(${q(BUCH)}))?.frontmatter`;
      await requireUntil(cdp, `!!${felder} && "title" in ${felder} && "author" in ${felder}`, "Edit metadata hat die Felder nicht angelegt");
      await cdp.evaluate(`
        await app.vault.process(app.vault.getAbstractFileByPath(${q(BUCH)}), (t) => t.replace(/^title:.*$/m, "title: ${TITEL}").replace(/^author:.*$/m, "author: ${AUTOR}"));
        await new Promise((r) => setTimeout(r, 600));
        return true;
      `);
      const opf = eintragText((await exportieren(cdp, EPUB)).zip, "OEBPS/content.opf");
      if (!opf.includes(`<dc:title>${TITEL}</dc:title>`) || !opf.includes(`>${AUTOR}</dc:creator>`)) throw new Error("Titel oder Autor fehlen in der .epub");
      await cdp.evaluate(`document.querySelectorAll(".notice").forEach((n) => n.remove()); app.workspace.rightSplit.collapse(); return true;`);
      const box = mobil ? TELEFON : await blatt(cdp, BUCH, 360, 340);
      if (mobil && !(await openExisting(cdp, BUCH, "source"))) throw new Error("Buch-Notiz liess sich nicht oeffnen");
      const text = await cdp.evaluate<string>(`return document.querySelector(".workspace-split.mod-root .cm-content")?.innerText ?? "";`);
      if (!text.includes(`title: ${TITEL}`) || !text.includes(`author: ${AUTOR}`)) throw new Error("Titel und Autor stehen nicht im Bild");
      return box;
    },
  },
];

const motiv = (v: Vorlage, mobil: boolean, eigenesCss: () => string): Motiv<Cdp> => ({
  name: mobil ? `${v.name}-mobil` : v.name,
  mobil,
  hauptstelle: mobil ? v.mobil : v.desktop,
  async run(cdp) {
    await zuruecksetzen(cdp, eigenesCss());
    const box = await v.lauf(cdp, mobil);
    await sleep(400);
    return box;
  },
});

// ---------------------------------------------------------------------------
// Sequenz fuer den Clip
// ---------------------------------------------------------------------------

/** Ursache (Alt+↓, Export), Wartezeit, Wirkung (Inhaltsverzeichnis aus der Datei). Schreibt erst, wenn jede Stufe belegt ist. */
async function sequenz(cdp: Cdp, herkunft: Herkunft, eigenesCss: string): Promise<string> {
  await zuruecksetzen(cdp, eigenesCss);
  const flaeche = await mitSeitenleiste(cdp, BUCH, SEQUENZ.breite, SEQUENZ.hoehe);
  const box: Rect = { ...flaeche, y: flaeche.y - HINWEIS_HOEHER };
  await zweitesKapitelFokussieren(cdp);
  await imAusschnitt(cdp, box, [".epub-sb-chapters", KNOPF]);
  /** `[x, y, Breite, Hoehe]` in Bildpixeln der Sequenz, fuer `schritte` in clipwerk. */
  const stelle = async (ausdruck: string): Promise<number[]> => {
    const r = await cdp.evaluate<Rect>(`const r = (${ausdruck}).getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height };`);
    const f = ZOOM * SEQUENZ.dichte;
    return [r.x - box.x, r.y - box.y, r.width, r.height].map((n) => Math.round(n * f));
  };
  const zeile = await stelle(`document.querySelectorAll(".epub-sb-chapter")[1]`);
  const knopf = await stelle(`document.querySelector(${q(KNOPF)})`);
  // Die Einbettungszeilen der Buch-Notiz: dort landet die neue Reihenfolge.
  const notiz = await stelle(`(() => {
    const r = [...document.querySelectorAll(".workspace-split.mod-root .cm-line")].filter((l) => l.textContent.startsWith("![[")).map((l) => { const b = document.createRange(); b.selectNodeContents(l); return b.getBoundingClientRect(); });
    const x = Math.min(...r.map((a) => a.left)), y = Math.min(...r.map((a) => a.top));
    const kasten = { x, y, width: Math.max(...r.map((a) => a.right)) - x, height: Math.max(...r.map((a) => a.bottom)) - y };
    return { getBoundingClientRect: () => kasten };
  })()`);
  const klicks = [{ key: "Export", x: Number((((knopf[0] as number) + (knopf[2] as number) / 2) / (SEQUENZ.breite * ZOOM * SEQUENZ.dichte)).toFixed(4)), y: Number((((knopf[1] as number) + (knopf[3] as number) / 2) / (SEQUENZ.hoehe * ZOOM * SEQUENZ.dichte)).toFixed(4)) }];
  const herk: Record<string, unknown> = { ...herkunft, license: "AGPL-3.0-or-later", theme: "Standard dunkel (Obsidian)", zoom: ZOOM, inhalt: "Fixture docs/images/fixture/listing", stellen: { zeile, knopf, notiz }, klicks };

  let seit = 0;
  let ergebnisEpub: Export | null = null;
  const schritte: Schritt[] = [
    { key: "Alt+ArrowDown", kind: "key", target: "kapitel", halt: 0.6, aktion: () => kapitelNachUnten(cdp) },
    { key: "Export", kind: "key", target: "knopf", halt: 0, aktion: async () => { seit = Date.now(); await exportKlicken(cdp); } },
    { key: "saved", kind: "key", target: "hinweis", halt: 0.6, aktion: async () => {
      ergebnisEpub = await exportAbwarten(cdp, EPUB, seit);
      pruefeReihenfolge(NACHHER, { "Liste im Panel": await kapitelliste(cdp), "nav.xhtml": navTitel(ergebnisEpub.zip) });
      await sleep(400);
      await imAusschnitt(cdp, box, [".notice"]);
      (herk.stellen as Record<string, number[]>).hinweis = await stelle(`document.querySelector(".notice")`);
    } },
    { key: "Inside", kind: "key", target: "buch", halt: 0.6, aktion: async () => {
      const e = ergebnisEpub as Export;
      await seiteZeigen(cdp, e, "nav.xhtml", box, { schriftPx: 18, erwartet: NACHHER, kopf: `Inside ${e.datei} · from the exported file` });
    } },
  ];
  const f = { x: box.x * ZOOM, y: box.y * ZOOM, width: box.width * ZOOM, height: box.height * ZOOM };
  const dpr = await cdp.evaluate<number>("return window.devicePixelRatio;");
  const ergebnis = await aufnehmen(cdp, SEQUENZ.name, schritte, { outDir: join(OUT_DIR, SEQUENZ.name), modus: "schritt", clip: f, scale: (SEQUENZ.dichte * ZOOM) / dpr, anschlag: 0.1, vorhalt: 0.8, herkunft: herk });
  ergebnis.herkunft.wartezeit_ms = (ergebnisEpub as unknown as Export).wartezeit_ms;
  await cdp.evaluate(`document.getElementById("listing-seite")?.remove(); return true;`);
  const schrift = await sequenzSchrift(cdp, LISTE, ergebnis.pixel_je_css);
  const imClip = schriftImClip(schrift.schrift_px * schrift.dichte, box.width * ZOOM * SEQUENZ.dichte, box.height * ZOOM * SEQUENZ.dichte);
  if (imClip < CLIP_FENSTER.schrift) throw new Error(`Schrift der Liste im Clip ${imClip.toFixed(1)} px, mindestens ${CLIP_FENSTER.schrift}`);
  return ergebnisSchreiben(join(OUT_DIR, SEQUENZ.name), { ...ergebnis, ...schrift });
}

// ---------------------------------------------------------------------------
// Ablauf
// ---------------------------------------------------------------------------

async function main(): Promise<void> {
  const desktop = VORLAGEN.map((v) => v.name);
  const mobile = VORLAGEN.filter((v) => v.nur !== "desktop").map((v) => `${v.name}-mobil`);
  const namen = [...desktop, SEQUENZ.name, ...mobile];
  if (argv.includes("--list")) { console.log(namen.join("\n")); return; }
  const port = Number(flag("--port"));
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || port === 9222) throw new Error("--port <1024-65535> ist Pflicht (Port der eigenen Zweitinstanz, nie 9222).");
  const nur = flag("--only")?.split(",");
  const unbekannt = (nur ?? []).filter((n) => !namen.includes(n));
  if (unbekannt.length > 0) throw new Error(`Unbekanntes Motiv ${unbekannt.join(", ")}; bekannt: ${namen.join(", ")}`);
  const dran = namen.filter((n) => !nur || nur.includes(n));
  const vault = stagingVaultDir(REPO_NAME);
  requireEigenerBuild(join(vault, ".obsidian", "plugins", PLUGIN_ID, "main.js"), join(cwd(), "main.js"));

  const haenge = async (): Promise<Cdp> => {
    const c = await attachTo("workspace", port, REPO_NAME);
    if (!c) throw new Error(`Kein Obsidian-Fenster mit dem Vault "${REPO_NAME}" auf Port ${port}.`);
    await requireVisible(c);
    console.log(`Instanz: ${(await bereiteInstanzVor(c, { pluginIds: [PLUGIN_ID], nurVault: REPO_NAME, sprache: "en" })).hinweis}`);
    return c;
  };
  let cdp = await haenge();
  const herkunft = await herkunftAus(cdp, cwd(), PLUGIN_ID);
  const vorherBestand = bestand(vault);
  const appVorher = await cdp.evaluate<[string, unknown][]>(`return ${q(APP_EINSTELLUNGEN)}.map((k) => [k, app.vault.getConfig(k)]);`);
  const eigenesCss = await cdp.evaluate<string>(`return ${PLUGIN}.settings.customCss;`);
  let fehler = 0;
  let mobil = false;
  let angelegt = false;
  try {
    await bereit(cdp, ZOOM);
    angelegt = true;
    await beispieleAnlegen(cdp);
    for (const name of dran) {
      try {
        if (name === SEQUENZ.name) {
          console.log(`  ✓ ${await sequenz(cdp, herkunft, eigenesCss)}`);
          continue;
        }
        const istMobil = name.endsWith("-mobil");
        const v = VORLAGEN.find((x) => x.name === name.replace(/-mobil$/, "")) as Vorlage;
        if (istMobil && !mobil) {
          await cdp.evaluate(`window.require("electron").webFrame.setZoomFactor(1); return true;`);
          mobil = true;
          cdp = await mobilEin(cdp, haenge, { dichte: 4, breite: TELEFON.width, hoehe: TELEFON.height });
          await bereit(cdp, 1);
        }
        console.log(`  ✓ ${await nimmMotiv(cdp, motiv(v, istMobil, () => eigenesCss), { outDir: OUT_DIR, dichte: istMobil ? 4 : 2, herkunft })}`);
      } catch (e) {
        fehler++;
        console.log(`  ✗ ${name}: ${(e as Error).message}`);
      }
    }
  } finally {
    try {
      if (angelegt) {
        await zuruecksetzen(cdp, eigenesCss).catch(() => undefined);
        await beispieleEntfernen(cdp);
        await sleep(500);
      }
      await cdp.evaluate(`
        for (const id of ["listing-ohne-rand"]) document.getElementById(id)?.remove();
        for (const [k, v] of ${q(appVorher)}) app.vault.setConfig(k, v);
        window.require("electron").webFrame.setZoomFactor(1);
        return true;
      `);
      if (mobil) await mobilAus(cdp);
      const rest = bestand(vault);
      if (q(rest) !== q(vorherBestand)) throw new Error(`Vault vorher ${vorherBestand.length}, nachher ${rest.length} Eintraege`);
    } catch (e) {
      fehler++;
      console.log(`  ✗ Vault steht nicht wieder wie vorher: ${(e as Error).message}`);
    }
    cdp.close();
  }
  if (fehler > 0) throw new Error(`${fehler} Motiv(e) offen`);
  console.log("\nJetzt die Bilder ANSEHEN.");
}

main().then(() => exit(0), (e: Error) => { console.error(e.message); exit(1); });
