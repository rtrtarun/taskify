import { chromium } from "playwright";
import { readdirSync, statSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(process.argv[2]);
const out = resolve(process.argv[3]);
mkdirSync(out, { recursive: true });
const views = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "phone", width: 390, height: 844 },
];
const browser = await chromium.launch();
for (const dir of readdirSync(root)) {
  if (!statSync(join(root, dir)).isDirectory()) continue;
  for (const page of ["tasks", "approvals"]) {
    for (const scheme of ["dark", "light"]) {
      for (const v of views) {
        const ctx = await browser.newContext({ viewport: { width: v.width, height: v.height }, colorScheme: scheme, deviceScaleFactor: 1 });
        const p = await ctx.newPage();
        await p.goto("file://" + join(root, dir, `${page}.html`), { waitUntil: "networkidle" });
        await p.waitForTimeout(600);
        await p.screenshot({ path: join(out, `${dir}-${page}-${scheme}-${v.name}.png`) });
        await ctx.close();
      }
    }
  }
}
await browser.close();
