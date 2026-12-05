// vendored from obsidian-kit@0.132.0, src/apps/epub-exporter/core/book-theme.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import { themeRoleValues, isSafeThemeValue, type ThemeRole, type ThemeValues, type ThemeVariant } from "../../../kit/theme-roles";
import { DEFAULT_BOOK_CSS } from "./epub-builder";

/** Das Buch-CSS mit den Werten eines Themes (Theme-Quelle, Runde C): die eingebauten Regeln, dahinter die Werte **wörtlich** (E-Reader können `var()` oft nicht, E7: nie
 *  rohes Theme-CSS), dahinter das eigene CSS der Einstellung. Hell gilt immer, dunkel steht in `prefers-color-scheme: dark`. Was nur die helle Seite setzt, nimmt der
 *  dunkle Block zurück, sonst stünde heller Code-Grund unter heller Schrift. Die Farb-Paare (Grund und Text) prüft der Aufrufer (`readExportTheme`). */

type Roles = Partial<Record<ThemeRole, string>>;

/** Rollen einer Variante, die in ein Stilblatt dürfen. */
function safeRoles(values: ThemeValues, variant: ThemeVariant): Roles {
  const out: Roles = {};
  const held = { ...themeRoleValues(values, variant) };
  // Eine Theme-Datei schreibt Schriften in der Theme-Form (E5); `--font-text` gibt es dort nicht.
  const fonts: [ThemeRole, string][] = [["fontText", "--font-text-theme"], ["fontMonospace", "--font-monospace-theme"]];
  for (const [role, name] of fonts) {
    const theme = values[variant].get(name);
    if (held[role] === undefined && theme !== undefined) held[role] = theme.trim();
  }
  for (const [role, value] of Object.entries(held) as [ThemeRole, string][]) if (value !== "" && isSafeThemeValue(value)) out[role] = value;
  return out;
}

const rule = (selector: string, declarations: (string | false)[]): string => {
  const kept = declarations.filter((d): d is string => d !== false);
  return kept.length === 0 ? "" : `${selector} { ${kept.map((d) => `${d};`).join(" ")} }`;
};

/** Die Farbregeln einer Variante. `taken`: die Rollen, die die helle Seite setzt und die dunkle ohne eigenen Wert zurücknehmen muss. */
function colorRules(r: Roles, taken: Roles): string[] {
  const set = (property: string, role: ThemeRole, reset: string, fallback?: ThemeRole): string | false => {
    const value = r[role] ?? (fallback === undefined ? undefined : r[fallback]);
    if (value !== undefined) return `${property}: ${value}`;
    return taken[role] !== undefined || (fallback !== undefined && taken[fallback] !== undefined) ? `${property}: ${reset}` : false;
  };
  return [
    rule("body", [set("color", "text", "inherit"), set("background-color", "background", "transparent")]),
    rule("a", [set("color", "accentText", "inherit", "accent")]),
    rule("blockquote", [set("color", "textMuted", "inherit"), set("border-left-color", "border", "currentColor")]),
    rule("pre, code", [set("background-color", "codeBackground", "transparent"), set("color", "codeText", "inherit")]),
    rule("th, td", [set("border-color", "border", "currentColor")]),
  ].filter((line) => line !== "");
}

/** Endet eine Schriftliste schon in einer allgemeinen Familie? Dann hängt kein Rückfall daran. */
const ENDS_GENERIC = /(?:^|,)\s*(?:serif|sans-serif|monospace|cursive|fantasy|system-ui)\s*$/;
const withFallback = (list: string, generic: string): string => (ENDS_GENERIC.test(list) ? list : `${list}, ${generic}`);

function fontRules(r: Roles): string[] {
  return [
    rule("body", [r.fontText !== undefined && `font-family: ${withFallback(r.fontText, "serif")}`]),
    rule("pre, code", [r.fontMonospace !== undefined && `font-family: ${withFallback(r.fontMonospace, "monospace")}`]),
  ].filter((line) => line !== "");
}

export function themedBookCss(values: ThemeValues | null, custom: string): string {
  const parts: string[] = [DEFAULT_BOOK_CSS];
  if (values !== null) {
    const light = safeRoles(values, "light");
    const dark = safeRoles(values, "dark");
    const hasColors = (r: Roles): boolean => r.background !== undefined && r.text !== undefined;
    const lightColors = hasColors(light) ? colorRules(light, {}) : [];
    const darkColors = hasColors(dark) ? colorRules(dark, hasColors(light) ? light : {}) : [];
    parts.push(...fontRules({ ...dark, ...light }), ...lightColors);
    if (darkColors.length > 0) parts.push(`@media (prefers-color-scheme: dark) {\n${darkColors.map((l) => `  ${l}`).join("\n")}\n}`);
  }
  if (custom.trim() !== "") parts.push(custom);
  return parts.join("\n");
}
