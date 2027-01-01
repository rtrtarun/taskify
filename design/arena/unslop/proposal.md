# Taskify, unslopped: the proofing desk

**Direction.** Taskify is a desk where agents hand in proofs and a person signs them off, so the screen should feel like marked-up copy under a glass sheet, not like a generic AI dashboard. Character: exact, accountable, unhurried. The chrome is plain graphite. Colour only appears where it means something: red for blocked and critical, blue for active, green for done and approve, amber for held.
**Signature.** The proofreader's caret (‸) in amber marks every agent proposal that is waiting for a person. It shows up in the rail count, on task rows, in the approvals queue and in the agent timeline. It's also the logo mark, drawn flat in the text colour.
**Moments.** Each screen has one rich element. On tasks it's the dependency route in the drawer (upstream, this task, downstream, with the task that's holding it marked). On approvals it's the field diff: struck values on red, inserted values on green, a word-level diff on the description, and the agent's reasoning as a margin note.
**Type.** IBM Plex Sans for the interface and IBM Plex Mono for IDs, times, counts and agent run stats (Google Fonts). I chose Plex for its open shapes at 13px and its true mono sibling, so IDs line up next to titles, and because its engineering-record feel suits a sign-off tool. I swapped it in for Inter, which nobody had actually chosen. Weights are 400, 500 and a rare 600. Everything is in sentence case.
**Colour.** One graphite ramp with three text roles. The primary action uses the ink colour (off-white on dark, near-black on light) rather than a brand hue. Blue no longer stands in for an accent, so it can only mean "active". The light theme keeps the same hues darkened for AA. The old light theme had indigo, and drew blocked in amber.
**Glass.** Frost is only on layers that float over the work: the rail, the top bar, the drawer, the status picker, the command palette (Ctrl K or the Search button), the decide bar and the toast. List rows, the diff and the queue stay solid. Rows run full width under the drawer, so the selected row's band shows blurred through it and ties the sheet to its row. There are two strengths. Chrome is 84% opaque and may only carry primary and secondary text (semantic colours appear there only as icons). The drawer is a 94% sheet that can carry every text role. Without backdrop-filter, or under prefers-reduced-transparency, both become solid.
**Contrast.** I checked against the worst backdrop: pure white behind dark glass, pure black behind light glass. On dark chrome, text scores 9.28 and text-2 4.59, and the red icon 3.62. On light chrome, text-2 scores 5.32 and the lowest semantic icon (green) 3.81. On the sheet, text-3 scores 4.58 on dark and 4.91 on light, and the lowest ink is light green at 4.86. On solid surfaces, text-3 on the selected row is 4.58 in both themes. Approve is 8.62 on dark (dark text on green) and 5.54 on light (white on green). Diff text: text-2 on red-soft is 6.33 on dark and 6.58 on light, and text on green-soft is 12.0 on dark and 15.5 on light.
**Motion.** Only the drawer (or sheet) opening, the picker, the palette and the toast move, using one curve. Nothing moves when you press J, K, A or R, and prefers-reduced-motion turns all motion off.
**Sample data.** Nine tasks, both awaiting proposals, the decomposer run and the comment voice all come from demo/seed.ts. To reach 16 rows and 7 proposals I added T-0010 to T-0016, some subtasks, one comment, and the blocker-investigator and taskify timeline events, all written in the same voice. IDs are shown as T-0001 style, taken from the seed's UUID suffixes.

## Tokens

Dark is the default:

```css
:root {
  color-scheme: dark;

  /* Type */
  --font: "IBM Plex Sans", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --mono: "IBM Plex Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --text-11: 0.6875rem;
  --text-12: 0.75rem;
  --text-13: 0.8125rem;
  --text-16: 1rem;
  --text-20: 1.25rem;
  --lh-16: 1rem;
  --lh-20: 1.25rem;
  --lh-24: 1.5rem;
  --w-regular: 400;
  --w-medium: 500;
  --w-strong: 600;

  /* Space, on a 4px grid */
  --s-1: 0.25rem;
  --s-2: 0.5rem;
  --s-3: 0.75rem;
  --s-4: 1rem;
  --s-5: 1.25rem;
  --s-6: 1.5rem;
  --s-8: 2rem;

  /* Layout */
  --rail: 13.75rem;
  --rail-collapsed: 3.5rem;
  --topbar: 3rem;
  --row: 2.25rem;
  --row-touch: 2.75rem;
  --drawer: 26.25rem;
  --queue: 23.75rem;
  --page: 90rem;

  /* Radius: keycap, control, card, panel */
  --r-key: 4px;
  --r-control: 8px;
  --r-card: 12px;
  --r-panel: 16px;

  /* Graphite ramp */
  --bg-deep: #0d0d0f;
  --bg: #111113;
  --surface: #161618;
  --surface-raised: #1e1e21;
  --surface-selected: #26262a;
  --line: rgb(237 237 240 / 0.08);
  --line-strong: rgb(237 237 240 / 0.14);
  --text: #ededf0;
  --text-2: #a8a8b0;
  --text-3: #8d8d95;

  /* Ink: the primary action is the text colour, not a hue */
  --ink: #ededf0;
  --on-ink: #111113;
  --focus: #ededf0;

  /* Meaning: red blocked and critical, blue active, green done and approve, amber held */
  --red: #f2696c;
  --red-soft: #352224;
  --on-red: #161618;
  --blue: #6ea8ff;
  --blue-soft: #222a38;
  --green: #52c98f;
  --green-soft: #1e2f29;
  --on-green: #0c1a13;
  --amber: #e9b04e;
  --amber-soft: #342c20;

  --status-todo: var(--text-3);
  --status-in_progress: var(--blue);
  --status-blocked: var(--red);
  --status-completed: var(--green);
  --status-archived: var(--text-3);

  /* Glass: chrome for rail, top bar, popovers, palette; sheet for the drawer */
  --glass-chrome: rgb(24 24 27 / 0.84);
  --glass-sheet: rgb(24 24 27 / 0.94);
  --glass-chrome-solid: #1a1a1d;
  --glass-sheet-solid: #19191c;
  --glass-blur: 20px;
  --glass-saturate: 1.2;
  --glass-edge: rgb(255 255 255 / 0.08);
  --glass-highlight: inset 0 1px 0 rgb(255 255 255 / 0.06);
  --shadow-float: 0 16px 40px rgb(0 0 0 / 0.45), 0 2px 6px rgb(0 0 0 / 0.3);
  --scrim: rgb(0 0 0 / 0.5);

  /* Motion: one curve, used by the drawer, popovers and toasts only */
  --ease: cubic-bezier(0.22, 1, 0.36, 1);
  --dur-fast: 140ms;
  --dur-menu: 180ms;
  --dur-enter: 360ms;
}

/* Light */
@media (prefers-color-scheme: light) {
  :root {
    color-scheme: light;
    --bg-deep: #efeff1;
    --bg: #f5f5f6;
    --surface: #ffffff;
    --surface-raised: #f2f2f4;
    --surface-selected: #e8e8ec;
    --line: rgb(24 24 27 / 0.08);
    --line-strong: rgb(24 24 27 / 0.14);
    --text: #18181b;
    --text-2: #52525b;
    --text-3: #676770;
    --ink: #18181b;
    --on-ink: #ffffff;
    --focus: #18181b;
    --red: #c2272d;
    --red-soft: #f9e9ea;
    --on-red: #ffffff;
    --blue: #2459c9;
    --blue-soft: #e9eefa;
    --green: #15783f;
    --green-soft: #e8f2ec;
    --on-green: #ffffff;
    --amber: #8a5a06;
    --amber-soft: #f3eee6;
    --glass-chrome: rgb(255 255 255 / 0.84);
    --glass-sheet: rgb(255 255 255 / 0.94);
    --glass-chrome-solid: #fbfbfc;
    --glass-sheet-solid: #ffffff;
    --glass-edge: rgb(24 24 27 / 0.1);
    --glass-highlight: inset 0 1px 0 rgb(255 255 255 / 0.7);
    --shadow-float: 0 12px 32px rgb(0 0 0 / 0.1), 0 1px 3px rgb(0 0 0 / 0.08);
    --scrim: rgb(24 24 27 / 0.24);
  }
}
```

## Unslop rules applied

- **Audit of the before** (styles.css, Layout.tsx, TaskList.tsx, ApprovalsPage.tsx):
  - the brand mark was a checkmark in a blue tile at weight 800
  - the nav used Unicode glyphs (☰ ✓ ◉ ● ⚙) and « » as icons
  - table headers were uppercase with tracking
  - filled pill badges on every status and priority cell meant everything was highlighted
  - weights ran 550, 600, 650 and 800
  - the primary was Tailwind blue on dark but indigo on light
  - blocked was amber in light mode
  - small headings had negative tracking
  - rows were about 44px, against the 36px spec
  - times used toLocaleString, so the format was mixed
  - the count pill was amber
  - the search placeholder was long
  - there was a catch-all 999px radius
- **Direction first**, in five lines: product, character, world (a proofing desk), moments, signature.
- **Spacing.** Everything sits on a 4px grid. Rows are 36px (44px on coarse pointers), nav rows are 32px with 2px gaps, and section labels sit closer to their own items. One column each for icons, IDs and times.
- **Colour.** One graphite ramp with three text roles and hairlines at 8% or 14%. The ink colour is the primary action. Semantic hues appear only where they carry meaning. There are no gradients or glows. Depth comes from surface steps, plus a soft neutral shadow on floating layers only.
- **Icons.** One lucide-style line set at 16px with a 1.5 stroke, in text-role colours. Status is a purpose-drawn state icon rather than a pill, and priority is a bar glyph where only P1 is red.
- **Copy.** Sentence case with no trailing periods on labels. "Search" instead of a long placeholder. Titles name the context. Changes always say what they compare against ("based on v2 · task is v2", "P3 → P2").
- **Type.** One family plus its mono, 13px body, tabular figures, no negative tracking below 16px, and no italics.
- **Layout.** Real app proportions: a 220px rail collapsing to 56px (below 80rem), a 48px top bar, a 420px drawer, and a 380px queue. The drawer becomes a full-screen sheet and the split pane stacks below 48rem.
- **Details.** Nested radii: 4 for keycaps, 8 for controls, 12 for cards, 16 for panels. Shortcuts are keycaps. Counts are quiet mono. Selection is a surface step plus an ink bar, and the keyboard cursor adds a stronger hairline. Focus rings are visible.
- **Visuals.** No decoration. The moments are built from the product's own content: the route and the diff.
- **Motion.** One easing curve with three durations. No transitions on selection or keyboard moves, and only transform and opacity are animated.
- **Where I bent the skill.** The skill says not to swap one trend, such as glass, for another. The brief makes glass a constraint, so I treat it as a material with a job (a sheet laid over the work), use it only on floating layers, and keep a solid fallback.
