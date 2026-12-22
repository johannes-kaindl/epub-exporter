// vendored from code-kit@0.131.1, src/ts/pure/zip.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** ZIP ohne Kompression (Methode „stored“) mit UTF-8-Kennzeichen — obsidian-frei, ohne I/O, ohne Uhr, ohne Zufall.
 *
 *  Herkunft: epub-exporter `src/core/zip-writer.ts:15` (`createZip`); bestellt vom hypertext-exporter (Spec 2026-11-18,
 *  H6, nur für die Ausgabeform Paket). Der Aufbau der Datei ist unverändert (gleiche Köpfe, gleiche Reihenfolge, fester
 *  DOS-Zeitstempel 1980-01-01 00:00), dazu kommt das UTF-8-Kennzeichen und die Prüfung der Eingabe.
 *
 *  Vertrag:
 *  - **Byte-gleich bei gleicher Eingabe:** die Einträge stehen in der übergebenen Reihenfolge, der Zeitstempel ist fest,
 *    es gibt keine Extra-Felder und keinen Kommentar. Für Namen, die nur aus ASCII bestehen, ist das Ergebnis
 *    byte-gleich zu dem des alten epub-exporter-Schreibers.
 *  - **UTF-8-Kennzeichen (Bit 11, `0x0800`)** im lokalen und im zentralen Kopf eines Eintrags, dessen Name ein Zeichen
 *    über U+007F enthält; reine ASCII-Namen tragen es nicht (so macht es auch Pythons `zipfile`). Die Namen sind immer
 *    UTF-8; ohne das Kennzeichen läse sie ein Entpacker nach der alten Zeichentafel (CP437), Umlaute würden zu Unsinn.
 *  - **Ein Name mit Nicht-ASCII gilt außerdem als „von Unix“** (zentraler Kopf: version made by 3, Modus `0644`). Apples `unzip` 6.00
 *    wandelt Namen eines Eintrags „von MS-DOS“ trotz Bit 11 aus der OEM-Zeichentafel um und kann die Datei dann nicht anlegen
 *    (gemessen 2026-12-22, macOS; `ditto` las beide Formen richtig). ASCII-Einträge bleiben byte-gleich.
 *  - **EPUB:** wer `mimetype` zuerst übergibt, bekommt es als ersten, unkomprimierten Eintrag ohne Extra-Feld an Byte 0.
 *  - **Kein ZIP64:** mehr als 65 535 Einträge oder ein Eintrag oder das Ganze ab 4 GiB wirft einen `RangeError`.
 *  - **Pfade:** nicht leer, ohne `\`, ohne NUL, ohne führenden `/`, ohne Segment `..`, nicht doppelt (nach exakter
 *    Schreibweise), höchstens 65 535 UTF-8-Bytes. Das schützt den Entpacker des Empfängers vor einem Pfad, der aus dem
 *    Zielordner herausführt; ein Verstoß wirft einen `RangeError`, es wird nichts umgeschrieben.
 *
 *  Imports: nur `./crc32` (beim Vendoren mitnehmen). */

import { crc32 } from "./crc32";

export interface ZipEntry {
  /** Pfad im Archiv, mit `/` getrennt, UTF-8. */
  path: string;
  data: Uint8Array;
}

/** Festes DOS-Datum 1980-01-01 und Zeit 00:00: das Archiv hängt nicht an der Uhr. */
const DOS_TIME = 0;
const DOS_DATE = 0x21;
const UTF8_FLAG = 0x0800;
/** "Made by" Unix (3), version 2.0, and the mode of a regular file `rw-r--r--` in the high half of the external attributes. */
const UNIX_MADE_BY = 0x0314;
const UNIX_FILE_0644 = 0x81a40000;
/** A folder entry (name ends in `/`): `rwxr-xr-x` plus the DOS folder bit; without the `x` its content cannot be opened after unpacking. */
const UNIX_FOLDER_0755 = 0x41ed0010;
const U16_MAX = 0xffff;
const U32_LIMIT = 0xffffffff;

function checkPath(path: string, seen: Set<string>): void {
  const fail = (why: string): never => {
    throw new RangeError(`zip: Pfad ${JSON.stringify(path)} ${why}`);
  };
  if (path === "") fail("ist leer");
  if (path.includes("\\")) fail("enthält einen Rückwärtsschrägstrich");
  if (path.includes("\0")) fail("enthält ein NUL-Zeichen");
  if (path.startsWith("/")) fail("beginnt mit einem Schrägstrich");
  if (path.split("/").includes("..")) fail("enthält ein Segment „..“");
  if (seen.has(path)) fail("kommt doppelt vor");
  seen.add(path);
}

function hasNonAscii(path: string): boolean {
  for (let i = 0; i < path.length; i++) if (path.charCodeAt(i) > 0x7f) return true;
  return false;
}

export function createZip(entries: readonly ZipEntry[]): Uint8Array {
  if (entries.length > U16_MAX) {
    throw new RangeError(`zip: ${entries.length} Einträge, ohne ZIP64 sind höchstens ${U16_MAX} möglich`);
  }
  const encoder = new TextEncoder();
  const seen = new Set<string>();
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    checkPath(entry.path, seen);
    const name = encoder.encode(entry.path);
    if (name.length > U16_MAX) throw new RangeError(`zip: Pfad ${JSON.stringify(entry.path)} ist länger als ${U16_MAX} Bytes`);
    const size = entry.data.length;
    if (size >= U32_LIMIT) throw new RangeError(`zip: Eintrag ${JSON.stringify(entry.path)} hat ${size} Bytes, ohne ZIP64 sind weniger als 4 GiB möglich`);
    const crc = crc32(entry.data);
    const flags = hasNonAscii(entry.path) ? UTF8_FLAG : 0;

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, flags, true);
    lv.setUint16(8, 0, true); // stored
    lv.setUint16(10, DOS_TIME, true);
    lv.setUint16(12, DOS_DATE, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, size, true);
    lv.setUint32(22, size, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    parts.push(local, entry.data);

    const cen = new Uint8Array(46 + name.length);
    const cv = new DataView(cen.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, flags ? UNIX_MADE_BY : 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, flags, true);
    cv.setUint16(10, 0, true); // stored
    cv.setUint16(12, DOS_TIME, true);
    cv.setUint16(14, DOS_DATE, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, size, true);
    cv.setUint32(24, size, true);
    cv.setUint16(28, name.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, !flags ? 0 : entry.path.endsWith("/") ? UNIX_FOLDER_0755 : UNIX_FILE_0644, true);
    cv.setUint32(42, offset, true);
    cen.set(name, 46);
    central.push(cen);

    offset += local.length + size;
    if (offset >= U32_LIMIT) throw new RangeError("zip: das Archiv ist ohne ZIP64 auf weniger als 4 GiB begrenzt");
  }

  const centralSize = central.reduce((n, c) => n + c.length, 0);
  const centralOffset = offset;
  if (centralOffset + centralSize + 22 >= U32_LIMIT) {
    throw new RangeError("zip: das Archiv ist ohne ZIP64 auf weniger als 4 GiB begrenzt");
  }

  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, centralOffset, true);

  const out = new Uint8Array(offset + centralSize + eocd.length);
  let p = 0;
  for (const part of parts) {
    out.set(part, p);
    p += part.length;
  }
  for (const c of central) {
    out.set(c, p);
    p += c.length;
  }
  out.set(eocd, p);
  return out;
}
