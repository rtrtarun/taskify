# Taskify web

React, TypeScript, Vite, TanStack Query, React Router. The API types come from `contract/openapi.yaml`. Do not edit `src/api/schema.d.ts` by hand.

```bash
npm ci
npm run generate    # make src/api/schema.d.ts again after a contract change
npm run lint && npm run typecheck && npm test
npm run dev         # sends /api to API_PROXY_TARGET (default http://localhost:8080)
npm run e2e         # Playwright; see below
```

The app always shows task text and comment text as text. The lint rules do not allow `innerHTML` or `dangerouslySetInnerHTML`.

## Browser tests

`npm run e2e` starts all the parts from this checkout (`e2e/global-setup.ts`):

- A temporary database with the migrations applied. `tools/e2edb` makes it on `E2E_DATABASE_URL`. The default is the compose Postgres on `localhost:5433`. The role must have CREATEDB.
- The mock AgentPulse on `E2E_MOCK_PORT` (9190).
- The mock model on `E2E_LLM_PORT` (9191). Agents are on in the server, but they are off in each workspace until a test turns them on.
- The Taskify server on `E2E_API_PORT` (8091).
- The app, which `vite preview` serves on `E2E_WEB_PORT` (4173). It sends `/api` to the server.

When the run ends, the setup removes the database and the processes. Each test uses its own tenant.

## Sign-in

Until the owner selects an identity provider (O2), the app accepts a development token from `make dev-token` (`cmd/devtoken`). The app keeps the token in memory only, so a reload signs the user out.

## Demo (GitHub Pages)

`VITE_DEMO=true` builds a demo that does not need a server. The API client sends its requests to an in-memory stand-in (`src/demo/`). The stand-in has sample tasks, agent proposals, notifications, and admin data. The sign-in page shows "Explore as a member" and "Explore as an admin". No data goes out of the browser, and a reload starts the demo again. The other builds do not include the demo code.

```bash
VITE_DEMO=true VITE_BASE=/taskify/ npm run build   # on Windows, set the variables first
npm run e2e:demo                                   # builds and tests it, as Pages publishes it
```

`.github/workflows/pages.yml` publishes the demo after each merge to `main` that changes `web/` or the contract. Do this setup one time: in the repository Settings, open Pages, and set Source to GitHub Actions. The site is at `https://<owner>.github.io/<repository>/`.

The demo server answers the routes that the screens use. It gives the status codes and error bodies of the contract (`If-Match` conflicts, stale proposals, `403` for a member on admin routes). When a screen starts to use a new endpoint, add the endpoint to `src/demo/server.ts`. Add its sample data to `src/demo/seed.ts`. The seed has types from the contract. Thus, if a contract change breaks the seed, `npm run typecheck` fails.

## Design system

The design is "Swiss glass" (F-001). The work is on solid sheets. Only the chrome is glass. The app is a high-density workspace for keyboard users. It is dark by default. A matching light set applies for `prefers-color-scheme: light`.

- **Tokens:** Each colour, size, radius, space, and duration is a CSS token at the top of `src/styles.css`. Other rules use only tokens. The canvas is `--bg`. Content uses `--surface`, `--surface-2`, and `--surface-3`, with `--line` hairlines. Text is `--text` and `--text-2`. The main action uses `--ink` and `--on-ink`.
- **Colour:** The interface is monochrome. Colour shows a meaning only: `--active` (blue) for in progress, `--blocked` (red) for blocked and critical, `--done` (green) for completed and approve, and `--held` (amber) for a proposal that waits for more than 1 hour. Each colour has a tint (`--active-bg` and the other `-bg` tokens) for pills.
- **Shape:** Each state has its own icon: a ring (to do), a half-filled ring (in progress), a ring with a line through it (blocked), a filled check (completed), and a box (archived). Priority shows as signal bars. Only P1 is red. Agents have square avatars. People have round avatars. In a diff, the old value has a minus sign and a line through it, and the new value has a plus sign. Thus colour is never the only signal.
- **Glass:** Only the chrome is glass: the rail, the top bar, the command palette, the state picker, the sticky decision bar, and the toasts. The glass tokens are `--glass`, `--glass-strong`, `--glass-line`, `--glass-hi`, and `--blur`. Lists, tables, and forms are on solid sheets. When `prefers-reduced-transparency` applies, or the browser cannot blur, the glass changes to `--surface`.
- **Type:** IBM Plex Sans (400, 500, 600) is the interface font. JetBrains Mono (400, 500) is for IDs, times, versions, and keys, with tabular figures. The files are in `public/fonts` with their SIL Open Font License files. The app does not get fonts from another site. Body text is 13px on a desktop and 14px on a phone. Fields are 16px on a phone, so that the phone does not zoom.
- **Density:** Rows are 36px high and controls are 30px high. On a touch screen (`pointer: coarse`), they are 44px. The task list is grouped by state. Its columns go away when the list becomes narrow (container queries), so that the title always has space.
- **Motion:** Only the task page entrance and the drawer slide (180ms, ease-out), the toasts (160ms), and the button press (scale 0.98) move. When `prefers-reduced-motion` applies, nothing moves.
- **Contrast:** `npm run contrast` examines each pair of text and background colours in the two themes against WCAG AA: 4.5:1 for text, and 3:1 for control borders, focus rings, and marks. It also examines text on glass over the worst backdrop. CI runs this check. Run it after you change a token.
- **Shell:** A left rail of 220px shows the workspace, the pages, a live count of the approvals that wait, and the person who is signed in (the user on one line, the tenant and role on the next). The rail collapses to 56px, and `localStorage` keeps that state. A top bar of 48px is above the content. Below 48rem, the rail is a panel that the menu button in the top bar opens. `Esc` closes it.
- **Drawer:** On the task list, the board, approvals, and notifications, a click on a task opens it in a 420px drawer on the right. The list stays open. `?task=<id>` holds the open task, so the back button and a copied link work. `Esc` closes the drawer and focus goes back to the row. In a field, the first `Esc` leaves the field. The drawer does not trap focus. Below 48rem it covers the screen. The task page (`/tasks/<id>`) and the graph page (`/tasks/<id>/graph`) stay as full pages.
- **Approvals:** The queue is on the left, in groups by urgency (critical first). The decision pane on the right shows a diff for each field, what the agent looked at, and a sticky bar with `Approve` and `Reject`. A reject asks for a reason, which goes on the task as a comment.
- **Keyboard:** `Ctrl/Cmd+K` opens the command palette (create task, go to a screen, show the board, my tasks, blocked tasks, toggle the sidebar, sign out). `C` starts a new task. `G` and then `T`, `A`, `B`, or `N` opens Tasks, Approvals, Brief, or Notifications. On a list, `J` and `K` move the selection and `Enter` opens the task. `E` opens the five-state picker (then `1` to `5`), and `B` blocks the task with a reason. On approvals, `A` approves and `R` rejects. On notifications, `S` snoozes for 2h. The palette shows the commands of the screen with their keys. The app ignores keys that you type into a field, and keys that you type while a dialog or a popover is open.
- **Visual QA:** For each pull request that changes `web/`, the workflow `visual-qa.yml` makes screenshots of the main screens (demo build, dark and light, 1440x900 and 390x844) with `playwright.visual.config.ts`. It puts them on the branch `visual-qa`, in the folder `pr-<number>/`.
- **Not built yet:** a dependency link by hand (F4), quiet hours and mutes (F5), and task deletion (F6). [docs/milestones.md](../docs/milestones.md) defines each item under "Planned next".
