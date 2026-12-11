// vendored from obsidian-kit@0.149.0, src/apps/epub-exporter/core/uuid.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { bytesToHex } from "../../../kit/bytes-hex";

// Generate an RFC-4122 v4 URN for the EPUB dc:identifier.
// rng is injectable so tests stay deterministic; the plugin passes Math.random.
export function generateUrnUuid(rng: () => number = Math.random): string {
  const bytes = new Uint8Array(16);
  for (let i = 0; i < 16; i++) bytes[i] = Math.floor(rng() * 256) & 0xff;
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40; // version 4
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80; // variant 10xx
  const hex = bytesToHex(bytes);
  return `urn:uuid:${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
