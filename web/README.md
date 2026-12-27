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

The app is a high-density workspace for keyboard users. It is dark by default. A matching light set applies for `prefers-color-scheme: light`.

- **Tokens:** Each colour, radius, and size is a CSS token at the top of `src/styles.css` (canvas `#0b0d10`, cards `#12151b`, hairlines `#1f242d`; red for blocked and critical, blue for active, green for completed and approve, amber for held). Body text is 13px on desktop and 15px on a phone. Rows are 36px. IDs and times use the mono font.
- **Contrast:** `npm run contrast` examines 56 pairs of text and background colours against WCAG AA, in the two themes. We changed two colours from the specification, because they gave less than 4.5:1 on the specified backgrounds. The muted text is `#94a0b4`, not `#64748b`. The primary button is `#2563eb`, not `#3b82f6`. Run the check after you change a token.
- **Shell:** A left rail of 220px shows the workspace name and a live count of the approvals that wait. The rail collapses to 56px, and `localStorage` keeps that state. A top bar of 48px is above the content. Below 48rem, the rail changes into a strip of links across the top.
- **Keyboard:** `Ctrl/Cmd+K` opens the command palette (create task, go to a screen, show the board, my tasks, blocked tasks, toggle the sidebar, sign out). `C` starts a new task. `G` and then `T`, `A`, `B`, or `N` opens Tasks, Approvals, Brief, or Notifications. The app ignores keys that you type into a field, and keys that you type while a dialog is open.
- **Not built yet:** the inspector drawer (F1), the approvals split-pane (F2), keyboard task actions (F3), a dependency link by hand (F4), quiet hours and mutes (F5), and task deletion (F6). [docs/milestones.md](../docs/milestones.md) defines each item under "Planned next".
