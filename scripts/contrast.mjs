/**
 * WCAG 2.2 contrast check of the colour pairs used in src/styles.css.
 *
 *   node scripts/contrast.mjs
 *
 * Reads the custom properties of every palette (gold in `:root` and
 * `:root[data-theme="light"]`, the others in `:root[data-palette="…"]`, dark then light),
 * so editing a colour there is enough; add a pair below when a new foreground/background
 * combination appears, and the palette name to the list when one is added.
 * Thresholds: 4.5 for text, 3 for large text (24 px, or 18.66 px bold) and UI boundaries.
 */
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf-8");
const block = (selector) => {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`${selector} not found in styles.css`);
  const body = css.slice(start, css.indexOf("}", start));
  return Object.fromEntries([...body.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})/g)].map((m) => [m[1], m[2]]));
};
const dark = block(":root");
const light = { ...dark, ...block(':root[data-theme="light"]') };
const PALETTES = { "gold dark": dark, "gold light": light };
for (const name of ["frost", "forest", "blood"]) {
  PALETTES[`${name} dark`] = { ...dark, ...block(`:root[data-palette="${name}"]`) };
  PALETTES[`${name} light`] = { ...light, ...block(`:root[data-palette="${name}"][data-theme="light"]`) };
}

const PAIRS = [
  ["text", "bg", 4.5, "body text"],
  ["text", "panel", 4.5, "text in cards"],
  ["muted", "bg", 4.5, "secondary text"],
  ["muted", "panel", 4.5, "secondary text in cards"],
  ["accent", "bg", 4.5, "titles, links"],
  ["accent", "panel", 4.5, "titles in cards"],
  ["bg", "accent", 4.5, "primary button label, search matches"],
  ["on-danger", "danger-bg", 4.5, "Stop / Confirmer label"],
  ["danger-text", "bg", 4.5, "error messages"],
  ["danger-text", "panel", 4.5, "error messages in cards"],
  ["bg", "muted", 4.5, "badge label"],
  ["bg", "text", 4.5, "tooltip label"],
  ["focus", "bg", 3, "focus ring"],
  ["focus", "panel", 3, "focus ring in cards"],
  ["control-border", "bg", 3, "input and button borders"],
  ["control-border", "panel", 3, "borders in cards"],
];

function luminance(hex) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = (c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

let failures = 0;
for (const [palette, vars] of Object.entries(PALETTES)) {
  console.log(`${palette} palette`);
  for (const [fg, bg, min, use] of PAIRS) {
    if (!vars[fg] || !vars[bg]) {
      console.log(`?? --${fg} or --${bg} missing`);
      failures++;
      continue;
    }
    const [hi, lo] = [luminance(vars[fg]), luminance(vars[bg])].sort((a, b) => b - a);
    const ratio = (hi + 0.05) / (lo + 0.05);
    const ok = ratio >= min;
    if (!ok) failures++;
    console.log(`${ok ? "ok  " : "FAIL"} ${ratio.toFixed(2).padStart(5)} (min ${min})  --${fg} on --${bg}  ${use}`);
  }
}
process.exitCode = failures > 0 ? 1 : 0;
