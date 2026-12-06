// Checks every text/background pair of the palette in src/styles.css against
// WCAG AA (4.5:1 for text, 3:1 for UI borders and focus rings). Run: npm run contrast
import { readFileSync } from "node:fs";

const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8").split("\r").join("");

function tokens(block) {
  const out = {};
  for (const m of block.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{6})\s*;/g)) out[m[1]] = m[2];
  return out;
}
const light = tokens(css.slice(css.indexOf(":root"), css.indexOf("@media (prefers-color-scheme: dark)")));
const darkBlock = css.slice(css.indexOf("@media (prefers-color-scheme: dark)"));
const dark = { ...light, ...tokens(darkBlock.slice(0, darkBlock.indexOf("}\n}") + 1)) };

const lum = (hex) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const ratio = (a, b) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

// [foreground token, background token, minimum]
const TEXT = 4.5, UI = 3;
const pairs = [
  ["text", "bg", TEXT], ["text", "surface", TEXT], ["text", "surface-2", TEXT],
  ["muted", "bg", TEXT], ["muted", "surface", TEXT], ["muted", "surface-2", TEXT],
  ["link", "bg", TEXT], ["link", "surface", TEXT],
  ["on-primary", "primary", TEXT], ["on-primary", "primary-hover", TEXT],
  ["on-danger", "danger", TEXT], ["on-danger", "danger-hover", TEXT],
  ["danger-text", "surface", TEXT], ["danger-text", "danger-soft", TEXT],
  ["warn-text", "warn-soft", TEXT], ["ok-text", "ok-soft", TEXT],
  ["status-todo-fg", "status-todo-bg", TEXT], ["status-in_progress-fg", "status-in_progress-bg", TEXT],
  ["status-blocked-fg", "status-blocked-bg", TEXT], ["status-completed-fg", "status-completed-bg", TEXT],
  ["status-archived-fg", "status-archived-bg", TEXT],
  ["prio-p1-fg", "prio-p1-bg", TEXT], ["prio-p2-fg", "prio-p2-bg", TEXT], ["prio-p3-fg", "prio-p3-bg", TEXT], ["prio-p4-fg", "prio-p4-bg", TEXT],
  ["border-strong", "surface", UI], ["focus", "surface", UI], ["focus", "bg", UI],
];

let bad = 0;
for (const [name, t] of [["light", light], ["dark", dark]]) {
  for (const [fg, bg, min] of pairs) {
    if (!t[fg] || !t[bg]) { console.log(`MISSING  ${name}: --${fg} or --${bg}`); bad++; continue; }
    const r = ratio(t[fg], t[bg]);
    if (r < min) { console.log(`FAIL ${r.toFixed(2)} < ${min}  ${name}: --${fg} ${t[fg]} on --${bg} ${t[bg]}`); bad++; }
  }
}
console.log(bad === 0 ? `Palette passes WCAG AA (${pairs.length * 2} pairs checked).` : `${bad} problem(s).`);
process.exit(bad === 0 ? 0 : 1);
