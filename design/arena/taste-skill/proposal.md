# Taskify F-001: graphite ledger, frosted edges (Taste Skill)

**Idea.** The work sits on solid paper; the tools float on frost. Rows, diffs and comments are on opaque graphite (or warm off-white in light), and only the chrome that moves over the work (rail, top bar, inspector drawer, command palette, state picker, toasts) is frosted glass. The one signature move: the selected row keeps running under the drawer's frosted edge, so the inspector visibly belongs to the row you picked.
**Colour.** The interface is neutral ink at three strengths on a near-black ground (light: near-black ink on off-white). Colour appears only where it means something: red blocked/critical, blue active, green completed/approve, amber held (a proposal waiting on you; a wait over a day). Every state also has its own shape, so colour is never the only signal. The only filled buttons are "New task" (ink) and "Approve" (green). No indigo or violet: the old light theme's #4f46e5 is gone.
**Type.** Host Grotesk for all text (13px body, 16px page title, 20px for the selected thing; 400/500/600) and JetBrains Mono for IDs, times, versions and job facts. This is the skill library's "host" pairing for quiet, exact software; Host Grotesk stays open and even at 13px in 36px rows, and JetBrains Mono is already in Taskify's stack. Both load from Google Fonts and fall back to system-ui / ui-monospace with no network.
**Glass.** 86% tint, 18px blur, 140% saturation, a 1px ring and a 1px top highlight. Text on glass uses only the first and second ink (checked against a pure white backdrop in dark and pure black in light: 9.70/5.71 and 12.23/6.41). State colours on glass are icons only (3:1 or better). Solid fallback under prefers-reduced-transparency and where backdrop-filter is missing.
**Motion.** Drawer slides in 16px over 240ms, the phone sheet rises 24px, toasts rise 8px over 200ms. J/K, Enter, A, R, S and the picker never animate. prefers-reduced-motion removes all of it.

Sample content comes from web/src/demo/seed.ts. To reach 16 rows and 6 proposals I added, in the seed's voice: T-010 to T-016, the subtasks, description and comment on T-004, the labels/due fields in the triage proposal, and proposals b, d and f. Short IDs (T-004) stand in for the seed's UUIDs.

## Tokens

These replace the token block at the top of web/src/styles.css. Status, priority and feedback tokens from the old file collapse into the five `--st-*` colours, their tints and `--approve`.

```css
:root {
  color-scheme: dark;

  /* Type */
  --font: "Host Grotesk", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --text-sm: 0.8125rem;   /* 13px: body, labels, mono */
  --text-md: 1rem;        /* 16px: page title */
  --text-lg: 1.25rem;     /* 20px: the selected thing */
  --leading: 1.54;        /* 20px at 13px */
  --weight-strong: 600;
  --weight-medium: 500;

  /* Ground and surfaces */
  --bg: #0d0e0f;
  --bg-lit: #17181b;
  --surface: #131416;
  --surface-2: #1a1b1e;
  --surface-3: #23252a;

  /* Ink */
  --ink: #edebe7;
  --ink-2: #b9b6b0;
  --ink-3: #918e88;
  --line: rgb(237 235 231 / 0.09);
  --line-2: rgb(237 235 231 / 0.16);
  --line-strong: #6f6e6c;
  --line-strong-glass: #918e88;

  /* Glass: chrome only (rail, top bar, drawer, palette, popovers) */
  --glass: rgb(24 25 28 / 0.86);
  --glass-solid: #191a1d;
  --glass-blur: 18px;
  --glass-saturate: 140%;
  --glass-ring: rgb(237 235 231 / 0.12);
  --glass-edge: rgb(255 255 255 / 0.06);

  /* State: the only colour in the interface */
  --st-todo: var(--ink-3);
  --st-active: #7eb0f2;
  --st-blocked: #f0786c;
  --st-done: #6ccb8f;
  --st-held: #e2b35a;
  --st-archived: var(--ink-3);
  --tint-blocked: rgb(240 120 108 / 0.12);
  --tint-done: rgb(108 203 143 / 0.12);
  --tint-held: rgb(226 179 90 / 0.12);

  /* Actions */
  --action: var(--ink);
  --on-action: var(--surface);
  --approve: var(--st-done);
  --on-approve: #0d0e0f;
  --focus: var(--ink);

  /* Shape and density */
  --r-sm: 4px;
  --r-md: 8px;
  --r-lg: 12px;
  --row: 2.25rem;
  --bar: 3rem;
  --rail: 13.75rem;
  --rail-collapsed: 3.5rem;
  --drawer: 26.25rem;
  --inset: 0.5rem;
  --shadow-float: 0 0 0 1px var(--glass-ring), 0 2px 6px rgb(0 0 0 / 0.35), 0 16px 40px rgb(0 0 0 / 0.45);

  /* Motion: drawer and toasts only */
  --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  --dur-drawer: 240ms;
  --dur-toast: 200ms;
}
@media (prefers-color-scheme: light) {
  :root {
    color-scheme: light;
    --bg: #f2f1ee;
    --bg-lit: #fbfaf8;
    --surface: #fcfcfb;
    --surface-2: #f4f3f1;
    --surface-3: #e9e8e4;
    --ink: #1a1a19;
    --ink-2: #4a4843;
    --ink-3: #67645e;
    --line: rgb(26 26 25 / 0.09);
    --line-2: rgb(26 26 25 / 0.16);
    --line-strong: #8a8884;
    --line-strong-glass: #67645e;
    --glass: rgb(252 251 249 / 0.86);
    --glass-solid: #f7f6f3;
    --glass-ring: rgb(26 26 25 / 0.12);
    --glass-edge: rgb(255 255 255 / 0.7);
    --st-active: #2a5fbf;
    --st-blocked: #b3372b;
    --st-done: #1d7543;
    --st-held: #875a00;
    --tint-blocked: rgb(179 55 43 / 0.09);
    --tint-done: rgb(29 117 67 / 0.09);
    --tint-held: rgb(135 90 0 / 0.09);
    --on-approve: #ffffff;
    --shadow-float: 0 0 0 1px var(--glass-ring), 0 2px 6px rgb(26 26 25 / 0.08), 0 16px 40px rgb(26 26 25 / 0.14);
  }
}

/* Glass fallbacks (same tokens, no new values) */
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) { .glass { background: var(--glass-solid); } }
@media (prefers-reduced-transparency: reduce) { .glass { background: var(--glass-solid); backdrop-filter: none; } }
```

WCAG checks (computed from these values): every text ink is 4.5:1 or better on bg, surface, surface-2, surface-3 and glass-solid in both themes (lowest: ink-3 on surface-3, 4.69 dark / 4.81 light); state colours as text 4.66 or better on every solid surface; state marks on their own diff tints 4.92 or better; field edges 3.13 or better; `--line-strong-glass` 3.53 / 4.14 on the worst-case glass composite.

## Taste Skill rules applied

- Workspace: start inside the task, a short inspector beside the selection, draft vs saved kept apart (current vs proposed, plus an "up to date" version check), empty values stated ("No due date"), click and key routes for every action, focus returns after the palette and the reject reason close.
- Operations: show both effects (waits for / blocks; "Approving applies all 3 changes at once"), tell pending from stale (freshness line, amber clock after a day), evidence beside the finding ("What it looked at"), row keys pinned in mono, commit once (a decided proposal can't be decided again; reject needs a reason).
- System: 90 to 95% neutral, one near-black warm ink (never #000), hairlines at 9 and 16% of the ink, one filled button per view, sentence case, nothing under 13px, no tracked capitals or mono eyebrows, one-colour Lucide icons at one stroke width, nested radii (12px floats, 8px inside), a quiet ground within five lightness points of black with one neutral light and no coloured glow.
- Product view craft: one selected state that the detail pane explains, one done / one next / the rest open, micro-detail in mono (IDs, versions, job, tokens, latency).
- Writing: plain 2 to 3 word buttons that do what they say ("Approve", "Reject proposal"), toasts that say what changed, the app's own wording where it exists, samples labelled (rail note, this file).
- Where the brief overrides the skill: the skill bans glass on product pages and badges; the brief asks for glass chrome and a lock pill, so glass stays on chrome only and the lock pill is the only pill.
- Not done: the skill's style.mjs deal, look.mjs render and browser task check (no browser here, scripts not run). Layout at 375, 768, 1024 and 1440 was reasoned from the CSS, not rendered.
