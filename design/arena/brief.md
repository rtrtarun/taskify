# Arena brief: the Taskify web UI (card F-001)

How might we make the Taskify web app look designed by a strong product designer, with a frosted-glass look, and not like a generic AI-made dashboard?

## Facts
- Taskify is a task tracker where AI agents propose changes and people approve them. The web app is a dense workspace for keyboard users: left rail (220px, collapses to 56px), 48px top bar, task list with 36px rows, board view, approvals queue, notifications, admin, a command palette (Ctrl+K). Dark by default, with a matching light theme under prefers-color-scheme: light.
- Current code: /home/claude/taskify/web/src (React + Vite, one stylesheet web/src/styles.css built on CSS tokens, no UI library, no Tailwind). Read styles.css, components/Layout.tsx, pages/tasks/TaskList.tsx, pages/approvals/ApprovalsPage.tsx and demo/seed.ts for real screens and real sample data (task titles, agents, statuses, priorities).
- Planned screens you must show (docs/milestones.md, F1 and F2):
  - F1 Task inspector drawer: 420px panel on the right of the task list; the list stays visible. It holds fields, comments, subtasks, the dependency list (upstream and downstream), the agent timeline, Archive or Restore in the header (no delete). Each list row has a state icon that opens the five-state picker (todo, in_progress, blocked, completed, archived). A task blocked by a dependency shows a lock pill. Keys: J/K move, Enter opens, Esc closes.
  - F2 Approvals split-pane: left, a list grouped by urgency (critical first); each card shows the agent, the task and the wait time. Right, a decision pane that shows the proposal as a diff for each field, with A (approve) and R (reject, asks a reason) hints.
- Status colours mean something: red for blocked and critical, blue for active, green for completed and approve, amber for held. You may change the hues, but keep the meaning.

## Constraints (not open)
- Glass: use frosted surfaces (backdrop-filter) where they give depth: rail, top bar, drawer, command palette, popovers. Keep list rows and body text on solid or near-solid surfaces. Text must meet WCAG AA (4.5:1 body, 3:1 large and UI) in both themes. Give a fallback under prefers-reduced-transparency and where backdrop-filter is missing.
- Density: body 13px on desktop, rows 36px, IDs and times in a mono font.
- Buildable: plain HTML and CSS with CSS custom properties that could replace the tokens at the top of styles.css. No framework, no Tailwind, no images, no icon fonts (inline SVG is fine). Google Fonts are allowed if you name why.
- Motion only on occasional things (drawer open, toasts). No motion on keyboard actions. Respect prefers-reduced-motion.
- Do not copy the branding, logo or exact look of a real product.

## What to make (in your own folder only)
1. tasks.html: the full app shell with the task list (at least 14 rows from the seed data, mixed states, one selected) and the F1 drawer open on the selected task.
2. approvals.html: the shell with the F2 split-pane (at least 6 proposals in 3 urgency groups, one selected with a field diff).
3. Each file: self-contained HTML with inline CSS; a dark theme by default and the light theme under @media (prefers-color-scheme: light); works from 375px wide (drawer becomes a full-screen sheet below 48rem; split-pane stacks) to 1440px.
4. proposal.md: the design direction in 5 to 10 lines (the idea, type choice, colour, how glass is used), then your full token list (the CSS custom properties), then which rules of your design skill you applied.
Each page must render with no network except optional Google Fonts.
