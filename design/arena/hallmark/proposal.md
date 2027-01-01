# Hallmark arena entry: Taskify web UI (F-001)

## Direction

- **The idea.** The record is solid; anything still in motion floats on glass. Task rows, diffs and comments sit on opaque graphite. The rail, top bar, inspector, state picker, palette, decision bar and toasts are frosted, because they are the layers that come and go or hold what is not yet decided.
- **Signature.** The selected row runs on under the inspector: its last cell lights a soft band behind the frosted drawer header, so row and drawer read as one object, and the band moves with J and K.
- **Colour only ever names a state.** There is no brand accent. Red is blocked and critical, blue is active, green is completed and approve, amber is held (a proposal waiting, an out-of-date proposal). Selection, focus and the primary action use the ink colour, so no hue is ever decoration. Every state also has a shape (ring, half-filled ring, barred ring, ticked ring, tray) and a word.
- **Ground.** Warm graphite, hue 70 at very low chroma (dark L 16.5, light L 95). It is not the cool blue-black every dark dashboard ships with, and the glass reads as smoked quartz over it.
- **Type.** Golos Text 400/600 for everything: a UI face drawn for small screen sizes (tall x-height, open shapes), so the 13px body and 36px rows stay readable; it is not on any default list. Azeret Mono 400 for ids, times, versions, token counts and tool names only, with tabular figures. Both come from Google Fonts and fall back to system faces with no network.
- **Glass, in numbers.** Thin glass (rail, top bar, drawer header, decision header): 82% dark, 80% light, blur 22px, saturate 1.35, carrying only `--text` and `--text-2`. Strong glass (drawer body, picker, palette, decision bar, toast): 88% dark, 86% light, carrying every text token. A 1px top highlight and an inset hairline give the edge; dark mode has no drop shadows. Under `prefers-reduced-transparency: reduce` or without `backdrop-filter`, both glass tokens become `--glass-solid`.
- **Contrast.** Checked by hand in OKLCH, converted to sRGB, with glass composited over the worst case backdrop: a full field of the text colour behind it. Thin glass: text 8.7 / 10.6, text-2 5.7 / 6.4 (dark / light). Strong glass: muted 5.0 / 5.1, red 5.3 / 4.65, amber 7.3 / 4.55. Solid surfaces: muted 6.1 or better on the selected row in both themes; state pills 5.3 or better on their own tints; approve label 8.3 / 5.4; field edges 3.9 / 3.8.
- **Motion.** Only the drawer slides in (420ms, transform only) and toasts settle (420ms). Row selection, the picker, the palette and J/K have no motion. Reduced motion turns both off.
- **Sample data.** From demo/seed.ts: 9 tasks (TSK-n is the seed's id(n)), comments, the decomposer job and its two turns, and the two waiting proposals. The seed has only 9 tasks and 2 proposals, so TSK-10 to TSK-16 and 4 proposals are added in the same voice.

## Tokens

Same names as the current block at the top of web/src/styles.css where one exists (`--bg`, `--surface`, `--surface-2`, `--border`, `--border-strong`, `--text`, `--muted`, `--link`, `--focus`, `--primary`, `--on-primary`, `--danger`, `--status-*-fg`, `--radius`, `--radius-sm`, `--row`, `--rail`, `--rail-collapsed`, `--font`, `--mono`); new ones added for glass, the four meanings, type sizes, space, motion and layers. The current `--ok-*`, `--warn-*`, `--info-*`, `--prio-*` and `--status-*-bg` tokens map onto `--green*`, `--amber*`, `--blue*` and `--red*`.

```css
:root {
  color-scheme: dark light;

  /* Surfaces and text (dark, the default) */
  --bg: oklch(0.165 0.006 70);
  --surface: oklch(0.195 0.006 70);
  --surface-2: oklch(0.228 0.007 70);
  --surface-3: oklch(0.268 0.009 70);
  --border: oklch(0.30 0.006 70);
  --border-strong: oklch(0.56 0.008 70);
  --text: oklch(0.935 0.008 80);
  --text-2: oklch(0.80 0.008 75);
  --muted: oklch(0.72 0.008 75);
  --link: oklch(0.935 0.008 80);
  --focus: oklch(0.935 0.008 80);

  /* Glass: thin for the rail and top bar, strong for drawer, popovers, palette */
  --glass: oklch(0.215 0.007 70 / 0.82);
  --glass-strong: oklch(0.225 0.007 70 / 0.88);
  --glass-solid: oklch(0.225 0.007 70);
  --glass-edge: oklch(0.95 0.01 80 / 0.10);
  --glass-ring: oklch(0.95 0.01 80 / 0.08);
  --glass-blur: 22px;
  --glass-saturate: 1.35;
  --scrim: oklch(0.12 0.006 70 / 0.55);

  /* Actions */
  --primary: oklch(0.935 0.008 80);
  --primary-hover: oklch(0.86 0.008 80);
  --on-primary: oklch(0.18 0.006 70);
  --approve: oklch(0.74 0.15 152);
  --approve-hover: oklch(0.80 0.15 152);
  --on-approve: oklch(0.20 0.03 152);
  --danger: oklch(0.75 0.14 25);
  --danger-soft: oklch(0.31 0.07 25);
  --on-danger: oklch(0.20 0.03 25);

  /* The four meanings: red blocked and critical, blue active, green done and approve, amber held */
  --red: oklch(0.75 0.14 25);
  --red-soft: oklch(0.31 0.07 25);
  --blue: oklch(0.77 0.10 250);
  --blue-soft: oklch(0.31 0.055 250);
  --green: oklch(0.79 0.13 152);
  --green-soft: oklch(0.31 0.06 152);
  --amber: oklch(0.83 0.12 80);
  --amber-soft: oklch(0.33 0.06 80);
  --diff-del: oklch(0.31 0.075 25);
  --diff-add: oklch(0.32 0.07 152);

  /* Task status, mapped onto the meanings */
  --status-todo-fg: var(--text-2);
  --status-in_progress-fg: var(--blue);
  --status-blocked-fg: var(--red);
  --status-completed-fg: var(--green);
  --status-archived-fg: var(--muted);

  /* Type */
  --font: "Golos Text", ui-sans-serif, system-ui, sans-serif;
  --mono: "Azeret Mono", ui-monospace, SFMono-Regular, Menlo, monospace;
  --text-xs: 0.6875rem;
  --text-sm: 0.75rem;
  --text-base: 0.8125rem;
  --text-md: 0.9375rem;
  --text-lg: 1.0625rem;
  --text-xl: 1.25rem;

  /* Space */
  --space-3xs: 2px;
  --space-2xs: 4px;
  --space-xs: 8px;
  --space-sm: 12px;
  --space-md: 16px;
  --space-lg: 24px;
  --space-xl: 40px;

  /* Shape, density and motion */
  --radius: 8px;
  --radius-sm: 4px;
  --radius-lg: 12px;
  --radius-pill: 999px;
  --row: 2.25rem;
  --control: 1.75rem;
  --topbar: 3rem;
  --rail: 13.75rem;
  --rail-collapsed: 3.5rem;
  --drawer: 26.25rem;
  --glass-inset: inset 0 1px 0 var(--glass-edge), inset 0 0 0 1px var(--glass-ring);
  --shadow-drop: 0 0 0 0 transparent;
  --shadow-float: var(--glass-inset), var(--shadow-drop);
  --leak: var(--text);
  --ease-out: cubic-bezier(0.16, 1, 0.3, 1);
  --ease-in: cubic-bezier(0.7, 0, 0.84, 0);
  --dur-micro: 120ms;
  --dur-short: 220ms;
  --dur-long: 420ms;
  --z-raised: 10;
  --z-dropdown: 100;
  --z-sticky: 200;
  --z-sticky-nav: 300;
  --z-modal: 400;
  --z-toast: 500;
}

@media (prefers-color-scheme: light) {
  :root {
    --bg: oklch(0.952 0.005 80);
    --surface: oklch(0.987 0.003 80);
    --surface-2: oklch(0.952 0.005 80);
    --surface-3: oklch(0.915 0.009 80);
    --border: oklch(0.885 0.005 80);
    --border-strong: oklch(0.60 0.01 75);
    --text: oklch(0.22 0.01 70);
    --text-2: oklch(0.37 0.01 70);
    --muted: oklch(0.46 0.01 70);
    --link: oklch(0.22 0.01 70);
    --focus: oklch(0.22 0.01 70);

    --glass: oklch(0.975 0.004 80 / 0.80);
    --glass-strong: oklch(0.98 0.004 80 / 0.86);
    --glass-solid: oklch(0.98 0.004 80);
    --glass-edge: oklch(1 0 0 / 0.7);
    --glass-ring: oklch(0.3 0.01 70 / 0.10);
    --scrim: oklch(0.3 0.01 70 / 0.25);

    --primary: oklch(0.22 0.01 70);
    --primary-hover: oklch(0.32 0.01 70);
    --on-primary: oklch(0.975 0.004 80);
    --approve: oklch(0.50 0.13 152);
    --approve-hover: oklch(0.44 0.12 152);
    --on-approve: oklch(0.985 0.01 152);
    --danger: oklch(0.50 0.17 27);
    --danger-soft: oklch(0.935 0.035 25);
    --on-danger: oklch(0.985 0.01 25);

    --red: oklch(0.50 0.17 27);
    --red-soft: oklch(0.935 0.035 25);
    --blue: oklch(0.48 0.14 255);
    --blue-soft: oklch(0.935 0.03 250);
    --green: oklch(0.46 0.11 152);
    --green-soft: oklch(0.935 0.04 152);
    --amber: oklch(0.49 0.10 70);
    --amber-soft: oklch(0.94 0.05 85);
    --diff-del: oklch(0.935 0.04 25);
    --diff-add: oklch(0.93 0.05 152);

    --shadow-drop: 0 18px 40px -18px oklch(0.3 0.02 70 / 0.35);
  }
}

/* No frosting: the glass turns into the solid it was hiding */
@media (prefers-reduced-transparency: reduce) {
  :root { --glass: var(--glass-solid); --glass-strong: var(--glass-solid); }
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  :root { --glass: var(--glass-solid); --glass-strong: var(--glass-solid); }
}
```

## Hallmark rules applied

- **App screen branch** (flow.md): no hero, fold or word budget; density is the design; colour restrained to state and selection; the signature is the object the tool is known by (the inspected row, the queue).
- **Floor 1 / gate 48:** every colour and font is a token in the two `:root` blocks; nothing literal below them.
- **Floor 2, 6, 7 / gates 10a, 15, 26a, 27, 62:** transitions list their properties; only `transform` and `opacity` animate; one instant 2px ink focus ring on everything; both animations stop under reduced motion; all content renders with scripting off (the script only toggles the picker, drawer, palette and rail).
- **Floor 4 / gate 34:** `overflow-x: clip` on `html` and `body`, no `100vw`.
- **Floor 9 and 10 / gates 54, 63, 67:** no eyebrows, no tracked capitals, no middle-dot meta strings, no decorative dots; labels, table heads and group heads are the body face a step smaller, sentence case.
- **Floor 11 / gates 2a, 4, 30a:** no gradients, no card in a card, inline SVG icons only.
- **Gate 19 and craft § 6:** no dashes, no buzzwords, the owner's own nouns (proposal, version, dependency, Decomposer); buttons are verbs.
- **Gates 29 and 7a:** no glow, no blobs, no pure black or white; dark elevation is lightness plus an inset hairline.
- **Gate 40 and 41:** every pair computed in both themes, glass against its worst backdrop.
- **Gate 64:** mono only for ids, times, versions and measurements.
- **Gate 70:** the comment box and reject reason post nowhere and print no success; Approve does nothing in the mock.
- **Dark mode file:** both themes from one token system, hue fixed, no shadows on dark, cards lighter than the ground.
- **Recorded in the CSS stamp:** body 13px (answered 75, the brief's density), app controls 28 to 32px with 44px hit areas (waived 39b), the band under the drawer (dismissed 29).
- **Not done:** the skill's `sloplint` and `theme.mjs` scripts were not run (the brief forbids running them), and there was no browser here to render screenshots, so the gates were walked by hand and the markup was checked with a parser.
