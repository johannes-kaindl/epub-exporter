// vendored from code-kit@0.100.0, src/ts/pure/media-registry.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
/** Medien-Registry für Pakete — jeder Medieninhalt bekommt genau einen Dateinamen unter `media/`, gebildet aus der
 *  SHA-256-Prüfsumme des Inhalts und der Dateiendung des erkannten Typs. Obsidian-frei, ohne I/O, ohne Uhr, ohne Zufall.
 *
 *  Herkunft: epub-exporter `src/core/image-registry.ts:30` (`ImageRegistry`, dort fortlaufende Namen `img-01` und Dedup
 *  über den Vault-Pfad) und `:17` (`mediaTypeForPath`); bestellt vom hypertext-exporter (Spec 2026-11-18, Abschnitt 10.11
 *  und H9). Bewusst anders als die Vorlage: der Name hängt nur am **Inhalt**, nicht an der Reihenfolge des Eintragens und
 *  nicht am Pfad. Ein epub-exporter, der auf diese Registry umstellt, bekommt statt `images/img-01.png` ein
 *  `media/<prüfsumme>.png`; das ist ein Verhaltenswechsel (CORE-META-21), kein Austausch gleicher Teile.
 *
 *  Vertrag:
 *  - Gleicher Inhalt → gleicher Name, auch unter verschiedenen Quellnamen (Eintrag bleibt einer).
 *  - Gleicher Quellname, verschiedener Inhalt → zwei Einträge mit verschiedenen Namen.
 *  - Die Namen hängen nicht von der Reihenfolge der Aufrufe ab; {@link MediaRegistry.entries} liefert nach `href` sortiert.
 *  - Typ: erst die Dateikopf-Kennung ({@link sniffMediaType}), dann der angegebene `mediaType`, dann die Endung des
 *    Quellnamens, sonst `application/octet-stream` mit Endung `bin`. Der Inhalt schlägt die Behauptung des Aufrufers.
 *  - SVG hat keine Kennung am Dateikopf und wird nicht erraten (Text, der `<svg` enthält, kann auch HTML sein); er kommt
 *    über `mediaType` oder die Endung. Dass er danach `checkSvg` besteht, bleibt Sache des Aufrufers.
 *
 *  Grenze: Der Name trägt die ersten `nameLength` (Standard 20) von 64 Hexzeichen. Teilen zwei verschiedene Inhalte dieses
 *  Präfix (bei 80 Bit praktisch ausgeschlossen), bekommt der später eingetragene den vollen Hash; nur in diesem Fall hängt
 *  ein Name von der Reihenfolge ab, und er ist nie falsch. Ist für denselben Inhalt kein erkennbarer Typ da und geben zwei
 *  Aufrufe verschiedene Typen an, gilt der des ersten Aufrufs.
 *
 *  Imports: nur `./sha256` (beim Vendoren mitnehmen). */

import { sha256Hex } from "./sha256";

/** Standardmäßige Länge des Hash-Präfixes im Dateinamen, in Hexzeichen. */
export const MEDIA_NAME_LENGTH = 20;

/** Ordner im Paket, unter dem jede Medien-Datei liegt (ohne Schrägstrich am Ende). */
export const MEDIA_DIR = "media";

const OCTET_STREAM = "application/octet-stream";

/** Typ → Endung. Die Reihenfolge der Schlüssel ist ohne Bedeutung; jeder Typ hat genau eine Endung. */
const EXT_BY_TYPE: Readonly<Record<string, string>> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/avif": "avif",
  "image/svg+xml": "svg",
  "application/pdf": "pdf",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "video/mp4": "mp4",
  "video/webm": "webm",
};

/** Endung (klein, ohne Punkt) → Typ, zusätzlich zur Umkehrung von {@link EXT_BY_TYPE}. */
const TYPE_BY_EXT: Readonly<Record<string, string>> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  m4v: "video/mp4",
  webm: "video/webm",
};

function extOf(name: string): string {
  const base = name.slice(Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\")) + 1);
  const dot = base.lastIndexOf(".");
  return dot <= 0 ? "" : base.slice(dot + 1).toLowerCase();
}

/** Typ zu einem Dateinamen oder Pfad nach der Endung; `null`, wenn sie unbekannt ist. */
export function mediaTypeForName(name: string): string | null {
  return TYPE_BY_EXT[extOf(name)] ?? null;
}

/** Dateiendung (ohne Punkt) zu einem Typ (Parameter nach „;“ und Groß-/Kleinschreibung egal); `null`, wenn unbekannt. */
export function extensionForMediaType(mediaType: string): string | null {
  const base = (mediaType.split(";")[0] ?? "").trim().toLowerCase();
  return EXT_BY_TYPE[base] ?? null;
}

function startsWith(bytes: Uint8Array, offset: number, sig: readonly number[]): boolean {
  if (bytes.length < offset + sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (bytes[offset + i] !== sig[i]) return false;
  return true;
}

function ascii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false;
  for (let i = 0; i < text.length; i++) if (bytes[offset + i] !== text.charCodeAt(i)) return false;
  return true;
}

/** Typ nach der Kennung am Dateikopf: PNG, JPEG, GIF, WebP, AVIF, PDF, MP3 (ID3 oder Frame), WAV, Ogg, MP4/M4A, WebM
 *  (EBML). `null`, wenn keine Kennung passt. Kein Raten über Text, also auch kein SVG. */
export function sniffMediaType(bytes: Uint8Array): string | null {
  if (startsWith(bytes, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (startsWith(bytes, 0, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (ascii(bytes, 0, "GIF87a") || ascii(bytes, 0, "GIF89a")) return "image/gif";
  if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WEBP")) return "image/webp";
  if (ascii(bytes, 0, "RIFF") && ascii(bytes, 8, "WAVE")) return "audio/wav";
  if (ascii(bytes, 0, "%PDF-")) return "application/pdf";
  if (ascii(bytes, 0, "OggS")) return "audio/ogg";
  if (startsWith(bytes, 0, [0x1a, 0x45, 0xdf, 0xa3])) return "video/webm";
  if (ascii(bytes, 0, "ID3") || (bytes.length >= 2 && bytes[0] === 0xff && ((bytes[1] ?? 0) & 0xe6) === 0xe2)) {
    return "audio/mpeg";
  }
  if (ascii(bytes, 4, "ftyp")) {
    // ISO-Basismedien: die Marke steht in den Bytes 8–11.
    if (ascii(bytes, 8, "avif") || ascii(bytes, 8, "avis")) return "image/avif";
    if (ascii(bytes, 8, "M4A ") || ascii(bytes, 8, "M4B ")) return "audio/mp4";
    return "video/mp4";
  }
  return null;
}

export interface MediaInput {
  /** Der Inhalt; er bestimmt Name und Dedup. */
  data: Uint8Array;
  /** Typ nach Angabe des Aufrufers (etwa aus dem Vault); die Kennung am Dateikopf geht vor. */
  mediaType?: string;
  /** Quellname oder -pfad, nur für die Endung als letzter Hinweis auf den Typ; geht nie in den Paketnamen ein. */
  name?: string;
}

export interface MediaRef {
  /** Pfad im Paket, immer `media/<hash>.<endung>`. */
  href: string;
  /** Voller SHA-256 des Inhalts, 64 Hexzeichen. */
  hash: string;
  mediaType: string;
  /** `true`, wenn derselbe Inhalt schon eingetragen war (auch unter anderem Quellnamen). */
  duplicate: boolean;
}

export interface MediaEntry {
  href: string;
  hash: string;
  mediaType: string;
  data: Uint8Array;
}

export interface MediaRegistryOptions {
  /** Länge des Hash-Präfixes im Namen, 1 bis 64; Standard {@link MEDIA_NAME_LENGTH}. */
  nameLength?: number;
}

export interface MediaRegistry {
  add(input: MediaInput): MediaRef;
  /** Alle Einträge, nach `href` sortiert (Ordnung nach UTF-16-Werten, nicht nach Gebietsschema). */
  entries(): MediaEntry[];
  readonly size: number;
}

function resolveType(input: MediaInput): string {
  const sniffed = sniffMediaType(input.data);
  if (sniffed) return sniffed;
  const declared = (input.mediaType?.split(";")[0] ?? "").trim().toLowerCase();
  if (declared !== "" && declared !== OCTET_STREAM) return declared;
  return (input.name ? mediaTypeForName(input.name) : null) ?? OCTET_STREAM;
}

/** Endungen, die ein Browser beim Öffnen einer Datei aus dem Paket ausführen oder als Dokument des Ursprungs lesen würde;
 *  für einen unbekannten Typ nehmen wir sie nicht aus dem Quellnamen, die Datei heißt `.bin`. */
const ACTIVE_EXT: ReadonlySet<string> = new Set([
  "html", "htm", "xhtml", "xht", "shtml", "js", "mjs", "cjs", "xml", "xsl", "xslt", "svgz", "hta", "swf", "jar", "exe",
]);

function extFor(mediaType: string, input: MediaInput): string {
  const known = extensionForMediaType(mediaType);
  if (known) return known;
  // Unbekannter Typ: die Endung des Quellnamens, wenn sie unbedenklich ist (nur Kleinbuchstaben und Ziffern, kein aktiver
  // Inhalt), sonst "bin".
  const own = input.name ? extOf(input.name) : "";
  return /^[a-z0-9]{1,8}$/.test(own) && !ACTIVE_EXT.has(own) ? own : "bin";
}

export function createMediaRegistry(options: MediaRegistryOptions = {}): MediaRegistry {
  const requested = options.nameLength ?? MEDIA_NAME_LENGTH;
  if (!Number.isInteger(requested) || requested < 1 || requested > 64) {
    throw new RangeError(`media-registry: nameLength muss eine ganze Zahl von 1 bis 64 sein, war ${String(requested)}`);
  }
  const byHash = new Map<string, MediaEntry>();
  const hrefs = new Set<string>();

  return {
    add(input: MediaInput): MediaRef {
      const hash = sha256Hex(input.data);
      const seen = byHash.get(hash);
      if (seen) return { href: seen.href, hash, mediaType: seen.mediaType, duplicate: true };

      const mediaType = resolveType(input);
      const ext = extFor(mediaType, input);
      let href = `${MEDIA_DIR}/${hash.slice(0, requested)}.${ext}`;
      // Gleiches Präfix, anderer Inhalt: der volle Hash ist nie doppelt (anderer Inhalt hat anderen Hash).
      if (hrefs.has(href)) href = `${MEDIA_DIR}/${hash}.${ext}`;
      hrefs.add(href);
      byHash.set(hash, { href, hash, mediaType, data: input.data });
      return { href, hash, mediaType, duplicate: false };
    },
    entries(): MediaEntry[] {
      return [...byHash.values()].sort((a, b) => (a.href < b.href ? -1 : a.href > b.href ? 1 : 0));
    },
    get size(): number {
      return byHash.size;
    },
  };
}
