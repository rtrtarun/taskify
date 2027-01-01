// Checks every text/background pair of the palette in src/styles.css against
// WCAG AA (4.5:1 for text, 3:1 for control borders, focus rings and marks),
// in the dark and the light theme. Text on glass is checked over the worst
// backdrop: the glass composited over a solid block of the theme's own text
// colour, which is harsher than any real blurred content. Run: npm run contrast
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8").split("\r").join("");

/** The text of the block that opens at the first "{" at or after `from`. */
function block(from) {
  const open = css.indexOf("{", from);
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return css.slice(open + 1, i);
  }
  throw new Error("unclosed block");
}

/** Hex colours as [r, g, b]; rgb(r g b / a) as [r, g, b, a]. var() references are resolved later. */
function tokens(text) {
  const out = {};
  for (const m of text.matchAll(/--([\w-]+):\s*([^;]+);/g)) {
    const v = m[2].trim();
    const hex = /^#([0-9a-fA-F]{6})$/.exec(v);
    const rgb = /^rgb\((\d+)\s+(\d+)\s+(\d+)(?:\s*\/\s*([\d.]+))?\)$/.exec(v);
    const ref = /^var\(--([\w-]+)\)$/.exec(v);
    if (hex) out[m[1]] = [0, 2, 4].map((i) => parseInt(hex[1].slice(i, i + 2), 16));
    else if (rgb) out[m[1]] = [+rgb[1], +rgb[2], +rgb[3], rgb[4] === undefined ? 1 : +rgb[4]];
    else if (ref) out[m[1]] = { ref: ref[1] };
  }
  return out;
}
const resolve = (t) => {
  for (const [k, v] of Object.entries(t)) if (v && v.ref) t[k] = t[v.ref];
  return t;
};

const LIGHT = "@media (prefers-color-scheme: light)";
const dark = resolve(tokens(block(css.indexOf(":root"))));
const light = resolve({ ...tokens(block(css.indexOf(":root"))), ...tokens(block(css.indexOf(":root", css.indexOf(LIGHT)))) });

const over = (top, below) => {
  const a = top[3] ?? 1;
  return [0, 1, 2].map((i) => top[i] * a + below[i] * (1 - a));
};
const lum = (c) => {
  const [r, g, b] = c.slice(0, 3).map((v) => v / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// [foreground token, background token, minimum]. A background written
// "glass@text" is that glass over a solid block of the text colour.
const TEXT = 4.5, UI = 3;
const SURFACES = ["bg", "surface", "surface-2", "surface-3"];
const MEANING = ["active", "blocked", "done", "held"];
const pairs = [
  // Body and secondary text on every surface.
  ...["text", "text-2"].flatMap((fg) => SURFACES.map((bg) => [fg, bg, TEXT])),
  // Status colours on the surfaces they appear on, and on their own tint (pills).
  ...MEANING.flatMap((fg) => ["surface", "surface-2", "surface-3", `${fg}-bg`].map((bg) => [fg, bg, TEXT])),
  ["archived", "surface", TEXT], ["archived", "surface-3", TEXT],
  ["text", "active-bg", TEXT], ["text", "held-bg", TEXT],
  // Buttons: ink, approve, reject (outline, and its hover tint).
  ["on-ink", "ink", TEXT], ["on-approve", "approve", TEXT],
  ["reject", "surface", TEXT], ["reject", "bg", TEXT], ["reject", "blocked-bg", TEXT],
  // Diff rows: the value on its tint, and the minus and plus marks.
  ["text", "del-bg", TEXT], ["text", "add-bg", TEXT], ["del", "del-bg", UI], ["add", "add-bg", UI],
  // Text on chrome glass and on strong glass (palette, toasts), over the worst backdrop.
  ...["text", "text-2", ...MEANING].map((fg) => [fg, "glass@text", TEXT]),
  ["text", "glass-strong@text", TEXT], ["text-2", "glass-strong@text", TEXT], ["done", "glass-strong@text", UI],
  // Control borders, the focus ring and the progress bar.
  ["line-strong", "surface", UI], ["line-strong", "surface-2", UI], ["line-strong", "bg", UI],
  ...SURFACES.map((bg) => ["focus", bg, UI]),
  ["done", "surface-3", UI], ["ink", "surface-3", UI],
];

function colour(t, name) {
  if (name.includes("@")) {
    const [top, below] = name.split("@");
    return t[top] && t[below] ? over(t[top], t[below]) : null;
  }
  return t[name] ?? null;
}

let bad = 0;
for (const [name, t] of [["dark", dark], ["light", light]]) {
  for (const [fg, bg, min] of pairs) {
    const f = colour(t, fg), b = colour(t, bg);
    if (!f || !b) { console.log(`MISSING  ${name}: --${fg} or --${bg}`); bad++; continue; }
    const r = ratio(f, b);
    if (r < min) { console.log(`FAIL ${r.toFixed(2)} < ${min}  ${name}: --${fg} on --${bg}`); bad++; }
  }
}
console.log(bad === 0 ? `Palette passes WCAG AA (${pairs.length * 2} pairs checked, glass over the worst backdrop included).` : `${bad} problem(s).`);
process.exit(bad === 0 ? 0 : 1);
