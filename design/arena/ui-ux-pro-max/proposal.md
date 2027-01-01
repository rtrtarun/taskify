# UI UX Pro Max: "Swiss glass" for Taskify

**Idea.** Swiss minimalism for the work, glass for the chrome. The list, the diff and every row of text sit on solid, hairline-ruled sheets; only the frame around them (rail, top bar, inspector drawer, command palette, state picker, the sticky decision bar and toasts) is frosted, floating over a dark canvas with two faint teal and blue glows, so depth says "this is chrome, the work is underneath".
**Colour.** The interface is monochrome ink on graphite (or on paper in light). Primary actions are inverted ink buttons and selection is a 2px ink bar, so colour is left entirely to meaning: blue active, red blocked and critical, green done and approve, amber held (a proposal waiting, or a wait past the 1 hour target). P2 no longer borrows amber; priority is drawn as signal bars, and only P1 turns red.
**Shape carries meaning too.** Each of the five states has its own icon shape (ring, half-filled ring, struck ring, filled check, box), agents have square avatars and people round ones, and diff rows carry − / + and strike-through, so nothing depends on hue.
**Type.** IBM Plex Sans (400/500/600) for the UI at 13px: an engineered grotesque that stays crisp at small sizes and gives Taskify a voice other than the default Inter. JetBrains Mono (already in the codebase) for IDs, times, versions, tokens and keys, with tabular figures. Both from Google Fonts; the system stack takes over offline.
**Glass rules.** Blur 20px, fill 84% (chrome) or 90% (drawer, palette, popovers) in dark, 86% / 92% in light, a 1px hairline and a top inner highlight. Every text colour used on glass was checked against the worst possible backdrop, a solid block of the opposite text colour, and still passes AA. `prefers-reduced-transparency` and browsers without `backdrop-filter` get solid surfaces.
**Motion.** Only the drawer entrance (slide 16px, 240ms, decelerate; a sheet rise on phones) and toasts. J/K, Enter, Esc, A, R and the state picker change things instantly. `prefers-reduced-motion` removes all of it.
**Responsive.** Rail 220px, auto-collapsing to 56px below 80rem; below 48rem it becomes an off-canvas panel, the drawer becomes a full-screen sheet and the approvals split stacks with a sticky decision bar. List columns give way by container query (due, labels, assignee, then ID and priority) so titles always keep room. Rows grow to 44px on coarse pointers.

## Tokens

These replace the token block at the top of `web/src/styles.css`.

```css
:root {
  color-scheme: dark;

  /* Type */
  --font: "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
  --mono: "JetBrains Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --fs-xs: 0.6875rem;   /* 11px: kbd, group counts */
  --fs-sm: 0.75rem;     /* 12px: meta, mono times */
  --fs: 0.8125rem;      /* 13px: body */
  --fs-md: 0.9375rem;   /* 15px: section and pane titles */
  --fs-lg: 1.125rem;    /* 18px: drawer title */
  --fs-xl: 1.25rem;     /* 20px: page title */
  --lh: 1.45;
  --lh-tight: 1.25;

  /* Canvas and surfaces */
  --bg: #0b0d10;
  --ambient-1: rgb(45 212 191 / 0.11);
  --ambient-2: rgb(122 167 255 / 0.09);
  --surface: #111419;
  --surface-2: #181c22;
  --surface-3: #20252d;
  --line: #262b33;
  --line-strong: #667080;

  /* Text and ink */
  --text: #e9ecf1;
  --text-2: #a3abb9;
  --ink: #e9ecf1;
  --on-ink: #0b0d10;
  --focus: #e9ecf1;

  /* Meaning: blue active, red blocked and critical, green done and approve, amber held */
  --active: #7aa7ff;
  --active-bg: #142340;
  --blocked: #ff8a80;
  --blocked-bg: #3a1619;
  --done: #5fd38d;
  --done-bg: #11301f;
  --held: #f2b84b;
  --held-bg: #33270d;
  --archived: #8a93a2;
  --approve: #5fd38d;
  --on-approve: #06140c;
  --reject: #ff8a80;
  --add: var(--done);
  --add-bg: var(--done-bg);
  --del: var(--blocked);
  --del-bg: var(--blocked-bg);

  /* Glass: chrome only */
  --glass: rgb(17 20 25 / 0.84);
  --glass-strong: rgb(17 20 25 / 0.90);
  --glass-line: rgb(255 255 255 / 0.08);
  --glass-hi: rgb(255 255 255 / 0.06);
  --blur: blur(20px) saturate(140%);
  --scrim: rgb(5 6 8 / 0.62);

  /* Elevation */
  --shadow-1: 0 1px 0 rgb(0 0 0 / 0.35);
  --shadow-float: 0 24px 48px -12px rgb(0 0 0 / 0.6), 0 0 0 1px rgb(0 0 0 / 0.35);

  /* Shape, space, density */
  --r-sm: 4px;
  --r: 6px;
  --r-lg: 10px;
  --r-xl: 14px;
  --sp-1: 4px;
  --sp-2: 8px;
  --sp-3: 12px;
  --sp-4: 16px;
  --sp-5: 20px;
  --sp-6: 24px;
  --sp-8: 32px;
  --row: 36px;
  --bar: 48px;
  --rail: 220px;
  --rail-collapsed: 56px;
  --drawer: 420px;
  --queue: 360px;

  /* Motion: occasional things only */
  --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-in: cubic-bezier(0.7, 0, 0.84, 0);
  --dur-enter: 240ms;
  --dur-exit: 160ms;

  /* Layers */
  --z-bar: 20;
  --z-rail: 30;
  --z-drawer: 40;
  --z-pop: 60;
  --z-palette: 80;
  --z-toast: 90;
}

@media (prefers-color-scheme: light) {
  :root {
    color-scheme: light;
    --bg: #f3f4f6;
    --ambient-1: rgb(13 148 136 / 0.10);
    --ambient-2: rgb(29 79 199 / 0.07);
    --surface: #ffffff;
    --surface-2: #f4f5f7;
    --surface-3: #eceef1;
    --line: #e3e6ea;
    --line-strong: #7d8696;
    --text: #14171c;
    --text-2: #4d5563;
    --ink: #14171c;
    --on-ink: #ffffff;
    --focus: #14171c;
    --active: #1d4fc7;
    --active-bg: #e8effd;
    --blocked: #b3241a;
    --blocked-bg: #fdeceb;
    --done: #126b3a;
    --done-bg: #e3f4ea;
    --held: #7f5300;
    --held-bg: #fbf0d9;
    --archived: #5f6776;
    --approve: #126b3a;
    --on-approve: #ffffff;
    --reject: #b3241a;
    --glass: rgb(255 255 255 / 0.86);
    --glass-strong: rgb(255 255 255 / 0.92);
    --glass-line: rgb(20 23 28 / 0.08);
    --glass-hi: rgb(255 255 255 / 0.7);
    --blur: blur(20px) saturate(160%);
    --scrim: rgb(20 23 28 / 0.32);
    --shadow-1: 0 1px 0 rgb(20 23 28 / 0.04);
    --shadow-float: 0 24px 48px -16px rgb(20 23 28 / 0.22), 0 0 0 1px rgb(20 23 28 / 0.06);
  }
}

@media (prefers-reduced-transparency: reduce) {
  :root { --glass: var(--surface); --glass-strong: var(--surface); --blur: none; }
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  :root { --glass: var(--surface); --glass-strong: var(--surface); }
}
@media (pointer: coarse) {
  :root { --row: 44px; }
}
```

Status pills map as: todo `--surface-3`/`--text`, in_progress `--active-bg`/`--active`, blocked `--blocked-bg`/`--blocked`, completed `--done-bg`/`--done`, archived `--surface-3`/`--archived`, held `--held-bg`/`--held`. Diffs use `--del-bg` and `--add-bg` behind `--text`, with the − and + marks in `--del` and `--add`.

### Contrast (WCAG 2.x, computed)

| Pair | Dark | Light |
|---|---|---|
| `--text` on `--surface` / `--surface-3` | 15.6 / 13.0 | 18.0 / 15.5 |
| `--text-2` on `--surface` / `--surface-3` | 8.0 / 6.7 | 7.5 / 6.5 |
| Status colours on `--surface-3` (lowest of active, blocked, done, held) | 6.5 | 5.7 |
| Status colour on its own tint (lowest) | 6.6 | 5.8 |
| `--archived` on `--surface-3` | 5.0 | 4.9 |
| `--text` on chrome glass over worst backdrop | 10.1 | 13.5 |
| `--text-2` on chrome glass over worst backdrop | 5.2 | 5.6 |
| Status colours on chrome glass over worst backdrop (lowest) | 5.0 | 4.9 |
| `--text-2` on strong glass over worst backdrop | 6.2 | 6.4 |
| `--on-ink` on `--ink`; `--on-approve` on `--approve`; reject button text | 16.4; 10.1; 8.3 | 18.0; 6.6; 6.6 |
| `--text` on `--del-bg` / `--add-bg` | 13.6 / 12.1 | 15.7 / 15.7 |
| `--line-strong` (input and control borders) on `--surface` / `--surface-2` | 3.7 / 3.4 | 3.7 / 3.4 |
| Focus ring (`--focus`) on any surface | ≥15.6 | ≥16.3 |

"Worst backdrop" means the glass composited over a solid block of the light text colour (#e9ecf1) under dark glass, and of the dark text colour (#14171c) under light glass, which is harsher than any real blurred content.

## Sample data

From `demo/seed.ts`: the nine tasks, their statuses, priorities, labels, descriptions, comments, the decomposer run (CreateSubtaskDAG, 900/120 tokens, 1.4s), the two waiting proposals (triage on the webhook task, blocker investigator on Postgres 17) and the learning suggestion (ops updates −8, 11 of 14 dismissed). The seed has only nine tasks and two task proposals, so to reach 16 rows and 6 proposals I added tasks TF-10 to TF-16 in the same voice (billing plan IDs, the customer announcement, a retry cap, staging migration, an on-call handbook, a palette focus fix, an archived experiment), three proposals (blocker investigator on TF-4, decomposer on TF-6, triage on TF-9), and two extra fields (due date, `incident` label) on the selected triage diff so the field-by-field diff shows more than one row. Short IDs (`TF-1` … `TF-16`) take the last digits of the seed UUIDs.

## UI UX Pro Max rules applied

- **Style selection (priority 4).** `products.csv` row "Productivity Tool" recommends Flat + Micro-interactions with Minimalism & Swiss as secondary; "Developer Tool / IDE" adds Dark Mode + Swiss and a command palette; `ui-reasoning.csv` makes keyboard shortcuts a must-have. `styles.csv` "Glassmorphism" lists "critical accessibility" and dense data as places not to use it, and the skill's density dial drops blur-heavy styles for dense tools. Result: Swiss for content, glass limited to chrome (`blur-purpose`, `effects-match-style`, `consistency` across both pages).
- **Glassmorphism checklist** from `styles.csv`: blur 10-20px (20px), subtle 1px light border, light-source highlight, and "text contrast 4.5:1 checked", here against the worst backdrop in both themes.
- **Palette.** `colors.csv` "Productivity Tool" (teal focus) and "Developer Tool" (code dark, blue focus) informed the graphite base and the teal glow; I kept teal out of the controls so it never competes with the four status hues (`color-semantic`, `color-palette-from-product`).
- **Typography.** `typography.csv` "Developer Mono" pairing (JetBrains Mono + IBM Plex Sans); `number-tabular` for IDs, times and tokens; `weight-hierarchy` 600 / 500 / 400; `font-loading` with `display=swap` and a system fallback.
- **Accessibility (priority 1).** `color-contrast` and `color-accessible-pairs` (table above), `color-not-only` and `color-not-decorative-only` (state shapes, − / +, lock icon, square agents), `focus-states` and `focus-appearance` (2px ink ring, 3:1 or more everywhere), `aria-labels` on every icon button, `icon-context` (decorative SVGs hidden), `keyboard-nav` and `keyboard-shortcuts` (J/K, Enter, Esc, S, 1-5, A, R, Ctrl K, [, all shown as `kbd` hints and `aria-keyshortcuts`), `skip-links`, `heading-hierarchy`, `reduced-motion`, `escape-routes` (Esc closes picker, then drawer; Cancel on reject), `dialog-focus` (native `dialog` for the palette), `focus-not-obscured` (sticky header and bars never cover the focused row).
- **Touch and interaction (priority 2).** `web-target-size` (24px minimum on desktop controls), `touch-target-size` (44px rows and buttons on coarse pointers and phones), `hover-vs-tap` (hover is decoration only), `cursor-pointer`.
- **Layout (priority 5).** `viewport-meta` without zoom lock, `horizontal-scroll` avoided (columns drop by container query, chips scroll only inside their row), `z-index-management` (20 / 30 / 40 / 60 / 80 / 90), `spacing-scale` on a 4px grid, `viewport-units` (`dvh`), `fixed-element-offset` and safe-area insets on the phone sheet.
- **Typography and colour (priority 6).** Body 13px on desktop per the brief, 14px on phones and 16px in inputs (`readable-font-size`, no iOS zoom); `line-length` capped at 60-72ch in descriptions and reasons; `truncation-strategy` with ellipsis plus full text in `title` and visually hidden text.
- **Animation (priority 7).** `excessive-motion` (two animated things in the product), `transform-performance` (transform and opacity only), `easing` (decelerate on enter), `exit-faster-than-enter` tokens (240 / 160ms), `no-blocking-animation`.
- **Forms and feedback (priority 8).** `input-labels` (visible label on the comment box and reject reason), `required-indicators`, `input-helper-text` (what the agent does with a rejection reason), `toast-accessibility` (`aria-live="polite"`, no focus steal), `toast-dismiss` (5s), `undo-support` (Undo on the approval toast), `destructive-emphasis` (reject in red, separate from approve), `confirmation-dialogs` handled by asking for a reason rather than an extra modal.
- **Navigation (priority 9).** `nav-state-active` (ink bar and weight), `nav-label-icon` (labels beside icons; titles when collapsed), `adaptive-navigation` (rail on desktop, off-canvas on phones), `search-accessible` (palette trigger in the top bar), `tab-badge` used sparingly (approvals count only).
- **Pre-delivery checklist** (`pro-rules.md`): no emoji icons, one hand-drawn 1.5px stroke icon family in an inline sprite, semantic tokens only, both themes checked separately, scrim measured, reduced motion supported, overlays don't hide focus.
