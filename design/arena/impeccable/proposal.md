# Taskify web UI: "Revision marks" (Impeccable)

## Direction
1. **Idea.** Taskify's real mechanism is that agents propose and people countersign, and every proposal is made against a task version (`base_task_version`). The look borrows from how drawing sets handle revisions, where every change carries a numbered delta mark. It lends the product four things only: type, palette, density, and one signature move. Navigation and controls stay standard.
2. **Signature move.** The revision mark `△ rev N` sits wherever a change happens: on list rows with a waiting proposal, on the inspector's agent timeline, and in the approval pane ("based on rev 1 · task is at rev 1, current"). When an agent's base revision is older than the task, the same mark turns amber and reads "out of date". That is the existing stale check, made visible before anyone presses Approve.
3. **Type.** Barlow (400/500/600) for all UI text. It comes from the DIN and technical-lettering family that drawing sets use, it has open apertures and low stroke contrast that hold up at 13px, and it is not one of the faces every generated dashboard reaches for. Red Hat Mono (400/500) covers IDs, times, revisions, tokens and errors, because it is compact enough for a 56px time column. Both load from Google Fonts. The system fallbacks keep the pages usable offline.
4. **Colour.** The dark ground is graphite, with a cool neutral light theme (no cream). Status hues keep their meaning: vermilion for blocked and critical, ultramarine for active, green for completed and approve, amber for held or out of date. Rhodamine (`--mark`) is the agent's markup layer: proposed values, agent names, the approvals count. Green appears only once something is approved, so a proposal never looks accepted before it is. Priority is neutral except P1.
5. **Glass.** Frosted film comes in two densities. Thin glass (0.86) is for chrome where content passes underneath: the top bar (rows scroll under it), the rail, and the state picker. Dense glass (0.93) is for surfaces that carry reading: the inspector, the palette, and toasts. The task list keeps running under the inspector, so row hairlines and the selected row's band continue beneath the film and tie the row to its inspector. Rows, the approval queue and the decision text stay on solid surfaces. Under `prefers-reduced-transparency` or without `backdrop-filter`, every glass surface switches to `--glass-solid`.
6. **Contrast.** Checked with WCAG math against each surface, and for glass against the worst-case backdrop: a `--text`-coloured fill behind the film. Thin glass over `#ecebe8` composites to `#383a3d` in dark; `--muted-glass` is 5.99:1 there and `--muted` is 4.90:1. In light, thin glass over `#16181c` composites to `#d8dadb`; the lowest text on it is `--ok-text` at 4.66:1. Approve is 5.32:1 (dark) and 5.86:1 (light), and input borders are at least 3.2:1. No pair fails.
7. **Density and motion.** Body text is 13px, rows are 36px (44px on touch), the type scale steps 11/12/13/15/17/18, and IDs and times are mono. Motion appears only when the inspector opens, the palette opens, a toast arrives, or the phone rail slides in. It uses an exponential ease-out, 220 to 260ms. Keyboard actions (J/K, picker, A/R) never animate. Reduced motion cuts animation to 1ms.
8. **Content.** Tasks #0001 to #0009, the Triage and Blocker investigator proposals, the learning suggestion, comments, the decomposer run and the outbox error all come from `demo/seed.ts`. Tasks #0010 to #0015 and three proposals are authored in the same voice so the brief's minimum counts are met. The inspector body is written for #0001 only: J/K moves the selection, but the drawer content does not change.
9. **Code impact.** The token names match `styles.css`, so the tokens below replace its `:root` blocks directly. New tokens are added alongside. One markup change is needed: Approve uses `.approve` (green) instead of `.primary`, because `--primary` is now neutral ink for ordinary submits.

## Tokens
```css
:root {
  color-scheme: dark;

  --bg: #111214;
  --surface: #16171a;
  --surface-2: #1d1f23;
  --hover: #1b1d21;
  --selected: #23262c;
  --border: #2a2c31;
  --border-strong: #6c707a;
  --text: #ecebe8;
  --muted: #a7aab1;
  --muted-glass: #b9bcc2;
  --link: #8cb4ff;
  --focus: #ecebe8;

  --primary: #ecebe8;
  --primary-hover: #ffffff;
  --primary-soft: #23262c;
  --on-primary: #16171a;
  --approve: #237a47;
  --approve-hover: #1f6f40;
  --on-approve: #ffffff;
  --danger: #b8321f;
  --danger-hover: #a02b1a;
  --danger-soft: #3a1c18;
  --danger-text: #ff9080;
  --on-danger: #ffffff;

  --ok: #237a47;
  --ok-soft: #16301f;
  --ok-text: #72d69d;
  --warn: #a06800;
  --warn-soft: #33270f;
  --warn-text: #efb553;
  --info: #3d6fd6;
  --info-soft: #182339;
  --info-text: #8cb4ff;

  --mark: #f796cf;
  --mark-soft: #3b1a30;

  --status-todo-bg: #23262c;
  --status-todo-fg: #c4c6cc;
  --status-in_progress-bg: #182339;
  --status-in_progress-fg: #8cb4ff;
  --status-blocked-bg: #3a1c18;
  --status-blocked-fg: #ff9080;
  --status-completed-bg: #16301f;
  --status-completed-fg: #72d69d;
  --status-archived-bg: #1d1f23;
  --status-archived-fg: #9a9ea6;

  --prio-p1-bg: #3a1c18;
  --prio-p1-fg: #ff9080;
  --prio-p2-bg: #23262c;
  --prio-p2-fg: #ecebe8;
  --prio-p3-bg: transparent;
  --prio-p3-fg: #a7aab1;
  --prio-p4-bg: transparent;
  --prio-p4-fg: #a7aab1;

  --glass-rgb: 27 29 33;
  --glass-thin: 0.86;
  --glass-dense: 0.93;
  --glass-solid: #1b1d21;
  --glass-blur: 20px;
  --glass-edge: rgb(255 255 255 / 0.07);
  --glass-sheen: rgb(255 255 255 / 0.05);

  --radius: 0.375rem;
  --radius-sm: 0.25rem;
  --radius-lg: 0.625rem;
  --row: 2.25rem;
  --rail: 13.75rem;
  --rail-collapsed: 3.5rem;
  --topbar: 3rem;
  --drawer: 26.25rem;
  --page: 80rem;
  --shadow: 0 1px 2px rgb(0 0 0 / 0.4);
  --shadow-lg: 0 18px 40px -12px rgb(0 0 0 / 0.6), 0 2px 6px rgb(0 0 0 / 0.35);
  --ease: cubic-bezier(0.16, 1, 0.3, 1);
  --dur-open: 220ms;
  --dur-toast: 260ms;

  --font: "Barlow", "Segoe UI", system-ui, -apple-system, sans-serif;
  --mono: "Red Hat Mono", ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  --fs-xs: 0.6875rem;
  --fs-sm: 0.75rem;
  --fs-base: 0.8125rem;
  --fs-md: 0.9375rem;
  --fs-lg: 1.0625rem;
  --fs-xl: 1.125rem;
}

@media (prefers-color-scheme: light) {
  :root {
    color-scheme: light;

    --bg: #eceef1;
    --surface: #fbfbfc;
    --surface-2: #f2f3f5;
    --hover: #f0f2f4;
    --selected: #e2e6ed;
    --border: #dcdfe4;
    --border-strong: #7f848e;
    --text: #16181c;
    --muted: #50555e;
    --muted-glass: #464b53;
    --link: #2350bd;
    --focus: #16181c;

    --primary: #16181c;
    --primary-hover: #2b2e34;
    --primary-soft: #e2e6ed;
    --on-primary: #fbfbfc;
    --approve: #1d7342;
    --approve-hover: #175f36;
    --on-approve: #ffffff;
    --danger: #b8321f;
    --danger-hover: #9a2816;
    --danger-soft: #fbe6e2;
    --danger-text: #ad2e1c;
    --on-danger: #ffffff;

    --ok: #1d7342;
    --ok-soft: #dff3e6;
    --ok-text: #1a6b3d;
    --warn: #a06800;
    --warn-soft: #fbefd3;
    --warn-text: #7d5000;
    --info: #2350bd;
    --info-soft: #e3eafb;
    --info-text: #2350bd;

    --mark: #9d2168;
    --mark-soft: #f8e3ef;

    --status-todo-bg: #e6e8ec;
    --status-todo-fg: #454a52;
    --status-in_progress-bg: #e3eafb;
    --status-in_progress-fg: #2350bd;
    --status-blocked-bg: #fbe6e2;
    --status-blocked-fg: #ad2e1c;
    --status-completed-bg: #dff3e6;
    --status-completed-fg: #1a6b3d;
    --status-archived-bg: #eceef1;
    --status-archived-fg: #5a5f68;

    --prio-p1-bg: #fbe6e2;
    --prio-p1-fg: #ad2e1c;
    --prio-p2-bg: #e6e8ec;
    --prio-p2-fg: #16181c;
    --prio-p3-bg: transparent;
    --prio-p3-fg: #50555e;
    --prio-p4-bg: transparent;
    --prio-p4-fg: #50555e;

    --glass-rgb: 248 249 250;
    --glass-solid: #f8f9fa;
    --glass-edge: rgb(22 24 28 / 0.1);
    --glass-sheen: rgb(255 255 255 / 0.9);

    --shadow: 0 1px 2px rgb(16 20 28 / 0.08);
    --shadow-lg: 0 18px 40px -14px rgb(16 20 28 / 0.28), 0 2px 6px rgb(16 20 28 / 0.08);
  }
}
```

## Impeccable rules applied
- **Mode: Operate.** The world lends only type, palette, density and one signature move. Shell, navigation, tables, tabs, buttons, menus and a listbox palette are all standard controls. I ran the product slop test: with the name covered, it reads as a task tracker.
- **Direction record.** The thesis (a revision mark, not a glowing dashboard), the world, the first viewport and the signature move were fixed before code. The candidate worlds came from outside the tools the audience uses (drawing sets, proofreading marks, signal-box tokens, lab countersigning), and drawing revisions won on both audience fit and product clarity. The skill's `concept-seed` roll and decision page were **not** run, because this brief forbids running the skill's scripts and the brief pins glass. I recorded the direction as pinned by the brief rather than rolled.
- **Colour strategy: Restrained, committed shell.** Graphite ground, with status colours doing real jobs and one extra role (`--mark`) that carries the agent layer. It avoids the AI palette tells (no purple or violet gradients, no cyan-on-dark, no glow halos, no radial spotlights, no cream ground).
- **Typography.** One UI family plus a mono used only for data (no monospace as costume). The faces come from the subject's world and avoid the overused-font list (Inter, Roboto, Geist, Plus Jakarta, Space Grotesk, IBM Plex, DM Sans, Instrument and others). The scale is fixed rem with no fluid type, and the h1 to body ratio is 1.38, so the hierarchy is not flat.
- **Craft floor, refused patterns.** No kicker or eyebrow above a heading: I found one in the decision header during critique and folded "Triage agent proposes" into the h2. No side-tab bars on rounded boxes: the reasoning block is a tinted panel, and row selection is a full-width band. No gradient text, no icon tiles above headings, no nested cards, no hard offset shadows, no pulsing dots, no emoji or Unicode glyphs as icons: the old ☰ ✓ ◉ ● ⚙ nav glyphs are replaced by one authored inline SVG set at a 1.5 stroke. Shadows all carry an offset. A hairline border with a wide shadow appears only on floating panels.
- **Browser surfaces.** Themed `::selection`, caret, thin scrollbars, a 2px focus ring in the text colour, tabular numerals, underline offset, and a skip link.
- **Operate specifics.** State-rich tokens (hover, selected, focus, disabled, out of date). No modal for reject: the reason is asked inline in the decision bar. Popovers are attached to `<body>` so no overflow can clip them. Container queries drop labels, then assignee, then ID and priority as the list narrows beside the inspector. Under 48rem the inspector becomes a full-screen sheet and the approvals split stacks.
- **Critique and audit (done by reading; no renderer was available).** Fixes from the pass: the kicker-shaped label above the decision heading; `aria-selected` on plain table rows, changed to `aria-current`; the page header sliding under the inspector at mid widths; a 10px avatar initial, raised to 11px; `var()` inside SVG presentation attributes, moved to `style`; status glyphs without a size outside buttons; `#` label prefixes that clashed with `#0001` IDs; no way to dismiss the phone rail, now closed with Esc or a click outside; hover on non-interactive status glyphs; no skip link. Markup balance, duplicate IDs, sprite references, CSS braces and JS syntax (`node --check`) were all verified clean.
