import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { BUILT_API_VERSION, useNewerServerVersion } from "../api/version";
import { useAuth } from "../auth/AuthProvider";
import { useAwaitingApprovals } from "../hooks/useAgents";
import CommandPalette, { useGlobalKeys, type Command } from "./CommandPalette";
import { quoteAttr } from "./format";
import { Avatar, BrandMark, Icon, type IconName } from "./Icon";
import { PageCommandsProvider, useCommandRegistry } from "./PageCommands";
import { TaskActionsProvider } from "./TaskActions";
import TaskDrawer from "./TaskDrawer";
import { hostsDrawer, useOpenTask } from "./TaskLink";

const RAIL_KEY = "taskify.rail";

/** After the drawer closes, focus goes back to the row (or link) that opened the task. */
function focusOrigin(id: string): void {
  const esc = quoteAttr(id);
  const el =
    document.querySelector<HTMLElement>(`[data-row="${esc}"] [data-task-link]`) ??
    document.querySelector<HTMLElement>(`[data-item-task="${esc}"]`) ??
    document.querySelector<HTMLElement>(`[data-task-link="${esc}"]`);
  el?.focus();
}

function RailLink({ to, label, icon, title, children }: { to: string; label: string; icon: IconName; title: string; children?: ReactNode }) {
  return (
    <NavLink to={to} title={title}>
      <span className="glyph" aria-hidden="true">
        <Icon name={icon} />
      </span>
      <span className="label">{label}</span>
      {children}
    </NavLink>
  );
}

export default function Layout() {
  const { identity, isAdmin, signOut } = useAuth();
  const newer = useNewerServerVersion();
  const navigate = useNavigate();
  const location = useLocation();
  const approvals = useAwaitingApprovals();
  const waiting = approvals.data?.data.agent_jobs?.length ?? 0;
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(RAIL_KEY) === "1");
  const [menu, setMenu] = useState(false);
  const [palette, setPalette] = useState(false);
  const openPalette = useCallback(() => setPalette(true), []);
  useGlobalKeys(openPalette);
  const registry = useCommandRegistry();
  const openTask = useOpenTask();

  // The drawer: on the screens that host it, `?task=<id>` opens it.
  const drawerId = hostsDrawer(location.pathname) ? new URLSearchParams(location.search).get("task") : null;
  const closeDrawer = useCallback(() => openTask(null), [openTask]);
  const shown = useRef<string | null>(null);
  useEffect(() => {
    const before = shown.current;
    shown.current = drawerId;
    if (before && !drawerId) focusOrigin(before);
  }, [drawerId]);

  // On a phone the menu closes when the page changes.
  const path = location.pathname;
  useEffect(() => setMenu(false), [path]);
  // When the menu opens, focus goes to the current page's link in it.
  useEffect(() => {
    if (!menu) return;
    const rail = document.getElementById("rail");
    (rail?.querySelector<HTMLElement>('nav a[aria-current="page"]') ?? rail?.querySelector<HTMLElement>("nav a"))?.focus();
  }, [menu]);

  function closeMenu() {
    setMenu(false);
    document.querySelector<HTMLElement>(".menu-btn")?.focus();
  }

  function toggleRail() {
    setCollapsed((c) => {
      localStorage.setItem(RAIL_KEY, c ? "0" : "1");
      return !c;
    });
  }

  const commands = useMemo<Command[]>(
    () => [
      { id: "new", label: "Create task", hint: "C", run: () => navigate("/tasks?new=1") },
      { id: "tasks", label: "Go to Tasks", hint: "G T", run: () => navigate("/tasks") },
      { id: "board", label: "Show the board", run: () => navigate("/tasks?view=board") },
      { id: "mine", label: "Show my tasks", run: () => navigate("/tasks?mine=1") },
      { id: "blocked", label: "Filter blocked tasks", run: () => navigate("/tasks?status=blocked") },
      { id: "approvals", label: "Go to Approvals", hint: "G A", run: () => navigate("/approvals") },
      { id: "brief", label: "Go to Brief", hint: "G B", run: () => navigate("/brief") },
      { id: "notifications", label: "Go to Notifications", hint: "G N", run: () => navigate("/notifications") },
      ...(isAdmin ? [{ id: "admin", label: "Go to Admin", run: () => navigate("/admin") }] : []),
      { id: "rail", label: "Toggle the sidebar", run: toggleRail },
      { id: "out", label: "Sign out", run: signOut },
    ],
    [navigate, isAdmin, signOut],
  );

  return (
    <PageCommandsProvider registry={registry}>
      <TaskActionsProvider>
        <div className="shell" data-rail={collapsed ? "collapsed" : "open"} data-menu={menu ? "open" : "closed"} data-drawer={drawerId ? "open" : "closed"}>
          <aside
            id="rail"
            className="rail glass"
            onKeyDown={(e) => {
              if (e.key === "Escape" && menu) closeMenu();
            }}
          >
            <div className="rail-head">
              <strong className="brand">
                <BrandMark />
                <span className="brand-name">Taskify</span>
              </strong>
              <button
                type="button"
                className="ghost icon-btn rail-toggle"
                onClick={toggleRail}
                aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                aria-pressed={collapsed}
              >
                <Icon name="panel" />
              </button>
              <button type="button" className="ghost icon-btn menu-close" onClick={closeMenu} aria-label="Close the menu">
                <Icon name="close" />
              </button>
            </div>
            <p className="workspace" title={`Workspace ${identity?.tenantId ?? ""}`}>
              <span className="dot" aria-hidden="true" />
              <span className="label">{identity?.tenantId}</span>
            </p>
            <nav aria-label="Main">
              <RailLink to="/tasks" label="Tasks" icon="tasks" title="Tasks (G T)" />
              <RailLink to="/approvals" label="Approvals" icon="approvals" title="Approvals (G A)">
                {waiting > 0 && (
                  <span className="count" aria-hidden="true" title={`${waiting} waiting`}>
                    {waiting}
                  </span>
                )}
              </RailLink>
              <RailLink to="/brief" label="Brief" icon="brief" title="Brief (G B)" />
              <RailLink to="/notifications" label="Notifications" icon="bell" title="Notifications (G N)" />
              {isAdmin && <RailLink to="/admin" label="Admin" icon="admin" title="Admin" />}
            </nav>
            <div className="rail-foot" title={`${identity?.userId} (${identity?.tenantId}, ${identity?.role})`}>
              <Avatar id={identity?.userId} />
              <span className="who label">
                <span className="visually-hidden">
                  {identity?.userId} ({identity?.tenantId}, {identity?.role})
                </span>
                <span className="who-name" aria-hidden="true">
                  {identity?.userId}
                </span>
                <span className="who-meta" aria-hidden="true">
                  {identity?.tenantId} · {identity?.role}
                </span>
              </span>
            </div>
          </aside>
          {menu && <div className="menu-scrim" aria-hidden="true" onClick={() => setMenu(false)} />}

          <div className="workspace-pane">
            <header className="topbar glass">
              <button
                type="button"
                className="ghost icon-btn menu-btn"
                onClick={() => setMenu((m) => !m)}
                aria-label="Open the menu"
                aria-expanded={menu}
                aria-controls="rail"
              >
                <Icon name="menu" />
              </button>
              <button
                type="button"
                className="palette-trigger"
                onClick={openPalette}
                aria-label="Search or run a command"
                aria-keyshortcuts="Control+K Meta+K"
              >
                <Icon name="search" />
                <span className="trigger-text">Search or run a command</span>
                <kbd>Ctrl K</kbd>
              </button>
              <button type="button" className="primary new-task" onClick={() => navigate("/tasks?new=1")} aria-label="New task" aria-keyshortcuts="C">
                <Icon name="plus" />
                <span>New task</span>
                <kbd aria-hidden="true">C</kbd>
              </button>
              <button type="button" className="ghost sign-out" onClick={signOut} aria-label="Sign out">
                <Icon name="signout" />
                <span>Sign out</span>
              </button>
            </header>
            {__DEMO__ && (
              <p role="status" className="notice">
                This is a demo with sample data. It runs entirely in your browser, nothing is sent anywhere, and a reload starts over.
              </p>
            )}
            {newer && (
              <p role="status" className="notice">
                The server is newer than this app (API {newer}, app built for {BUILT_API_VERSION}). Reload the page to get the latest version.
              </p>
            )}
            <div className="stage">
              <Outlet />
              {drawerId && <TaskDrawer id={drawerId} onClose={closeDrawer} />}
            </div>
          </div>
          {palette && <CommandPalette commands={[...registry.all(), ...commands]} onClose={() => setPalette(false)} />}
        </div>
      </TaskActionsProvider>
    </PageCommandsProvider>
  );
}
