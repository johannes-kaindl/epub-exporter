// vendored from obsidian-kit@0.132.0, src/apps/epub-exporter/core/spine-reorder.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { matchEmbedLine } from "./spine-parser";

export type ReorderResult =
  | { ok: true; body: string }
  | { ok: false; reason: "noop" | "out-of-range" | "conflict" };

// Reorder the embed spine by MOVING RAW LINES between their existing slots.
//
// Never rebuild an embed line from a parsed target: parseEmbedSpine drops alias
// and heading (`![[A|Alias]]` → "A"), so regenerating would silently destroy
// them — the same bug class the Phase-2 review caught in rewriteImageRefs.
// Because only the *contents* of the embed slots are permuted, everything else
// (prose, headings, blank lines, indentation) stays byte-identical and the line
// count is unchanged.
//
// `expectedCount` is the conflict guard: it is the number of chapters the panel
// was showing. If the file disagrees at write time, someone edited the note in
// between and the caller's indices no longer mean anything.
export function reorderSpine(
  body: string,
  from: number,
  to: number,
  expectedCount: number
): ReorderResult {
  if (from === to) return { ok: false, reason: "noop" };

  // Detect the *predominant* line ending, not merely "any CRLF present" —
  // a body mixing both styles must not have its LF lines silently upgraded
  // to CRLF, which would break the byte-identical/minimal-diff promise for
  // every line that wasn't touched by the move.
  const crlfCount = (body.match(/\r\n/g) ?? []).length;
  const lfCount = (body.match(/\n/g) ?? []).length; // \r\n also ends in \n, so this counts both
  const eol = crlfCount > lfCount - crlfCount ? "\r\n" : "\n";
  const lines = body.split(/\r?\n/);

  const slots: number[] = [];
  lines.forEach((line, i) => {
    if (matchEmbedLine(line) !== null) slots.push(i);
  });

  if (slots.length !== expectedCount) return { ok: false, reason: "conflict" };
  if (from < 0 || from >= slots.length || to < 0 || to >= slots.length) {
    return { ok: false, reason: "out-of-range" };
  }

  const raw = slots.map((i) => lines[i]);
  const moved = raw.splice(from, 1);
  raw.splice(to, 0, ...moved);
  slots.forEach((lineIndex, slot) => {
    lines[lineIndex] = raw[slot] ?? "";
  });

  return { ok: true, body: lines.join(eol) };
}
