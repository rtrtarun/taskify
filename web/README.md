# Taskify web

React, TypeScript, Vite, TanStack Query, React Router. API types are generated from `contract/openapi.yaml`; never edit `src/api/schema.d.ts` by hand.

```bash
npm ci
npm run generate    # regenerate src/api/schema.d.ts after a contract change
npm run lint && npm run typecheck && npm test
npm run dev         # proxies /api to API_PROXY_TARGET (default http://localhost:8080)
npm run e2e         # Playwright; see below
```

Task and comment text is always rendered as text; the lint rules ban `innerHTML` and `dangerouslySetInnerHTML`.

## Browser tests

`npm run e2e` starts everything from this checkout (`e2e/global-setup.ts`): a throwaway migrated database made by `tools/e2edb` on `E2E_DATABASE_URL` (default: the compose Postgres on `localhost:5433`; the role needs CREATEDB), the mock AgentPulse on `E2E_MOCK_PORT` (9190), the mock model on `E2E_LLM_PORT` (9191, agents are on in the server but off in every workspace until a test turns them on), and the Taskify server on `E2E_API_PORT` (8091), with the app served by `vite preview` on `E2E_WEB_PORT` (4173) proxying `/api` to the server. The database and processes are removed when the run ends. Each test uses a tenant of its own.

## Sign-in

Until an identity provider is chosen (O2) the app takes a development token from `make dev-token` (`cmd/devtoken`). The token is kept in memory only, so a reload signs the user out.

## Demo (GitHub Pages)

`VITE_DEMO=true` builds a demo that needs no server: the API client sends its requests to an in-memory stand-in (`src/demo/`) with sample tasks, agent proposals, notifications, and admin data, and the sign-in page offers "Explore as a member" and "Explore as an admin". Nothing leaves the browser, and a reload starts over. The demo code is left out of every other build.

```bash
VITE_DEMO=true VITE_BASE=/taskify/ npm run build   # on Windows, set the variables first
npm run e2e:demo                                   # builds and tests it, as Pages publishes it
```

`.github/workflows/pages.yml` publishes it on every merge to `main` that touches `web/` or the contract. One-time setup: repository Settings, Pages, Source: GitHub Actions. The site is at `https://<owner>.github.io/<repository>/`.

The demo server answers the routes the screens use, with the contract's status codes and error bodies (`If-Match` conflicts, stale proposals, `403` for a member on admin routes). When a screen starts using a new endpoint, add it to `src/demo/server.ts`, and its sample data to `src/demo/seed.ts`; the seed is typed against the contract, so a contract change that breaks it fails `npm run typecheck`.

## Design system

A keyboard-first, high-density workspace, dark by default with a matching light set for `prefers-color-scheme: light`.

- **Tokens:** every colour, radius and size is a CSS token at the top of `src/styles.css` (canvas `#0b0d10`, cards `#12151b`, hairlines `#1f242d`; red for blocked and critical, blue for active, green for completed and approve, amber for held). Body text is 13px on desktop (15px on a phone), rows are 36px, and ids and times use the mono font.
- **Contrast:** `npm run contrast` checks 56 text and background pairs against WCAG AA in both themes. Two spec colours were adjusted to pass it: the muted text is `#94a0b4` rather than `#64748b`, and the primary button is `#2563eb` rather than `#3b82f6`, since both fall below 4.5:1 with the specified backgrounds. Run it after changing a token.
- **Shell:** a 220px left rail (collapses to 56px, remembered in `localStorage`) with the workspace name and a live count of approvals waiting, and a 48px top bar. Below 48rem the rail becomes a strip of links across the top.
- **Keyboard:** `Ctrl/Cmd+K` opens the command palette (create task, go to a screen, show the board, my tasks, blocked tasks, toggle the sidebar, sign out). `C` starts a new task, and `G` then `T`, `A`, `B` or `N` goes to Tasks, Approvals, Brief or Notifications. Keys typed into a field, or while a dialog is open, are left alone.
- **Not built yet:** the right-hand inspector drawer, the split-pane approvals queue with `A`/`R`/`S` shortcuts, link-a-dependency editing (the API only reads dependencies), per-event mutes and quiet hours (no endpoint), and task deletion. See [docs/milestones.md](../docs/milestones.md).
