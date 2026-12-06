import { useCallback, useMemo, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { BUILT_API_VERSION, useNewerServerVersion } from "../api/version";
import { useAuth } from "../auth/AuthProvider";
import { useAwaitingApprovals } from "../hooks/useAgents";
import CommandPalette, { useGlobalKeys, type Command } from "./CommandPalette";

const RAIL_KEY = "taskify.rail";

export default function Layout() {
  const { identity, isAdmin, signOut } = useAuth();
  const newer = useNewerServerVersion();
  const navigate = useNavigate();
  const approvals = useAwaitingApprovals();
  const waiting = approvals.data?.data.agent_jobs?.length ?? 0;
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(RAIL_KEY) === "1");
  const [palette, setPalette] = useState(false);
  const openPalette = useCallback(() => setPalette(true), []);
  useGlobalKeys(openPalette);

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
    <div className="shell" data-rail={collapsed ? "collapsed" : "open"}>
      <aside className="rail">
        <div className="rail-head">
          <strong className="brand">
            <span className="brand-name">Taskify</span>
          </strong>
          <button type="button" className="ghost rail-toggle" onClick={toggleRail} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed}>
            <span aria-hidden="true">{collapsed ? "»" : "«"}</span>
          </button>
        </div>
        <p className="workspace" title={`Workspace ${identity?.tenantId ?? ""}`}>
          <span className="dot" aria-hidden="true" />
          <span className="label">{identity?.tenantId}</span>
        </p>
        <nav aria-label="Main">
          <NavLink to="/tasks">
            <span className="glyph" aria-hidden="true">{"☰"}</span>
            <span className="label">Tasks</span>
          </NavLink>
          <NavLink to="/approvals">
            <span className="glyph" aria-hidden="true">{"✓"}</span>
            <span className="label">Approvals</span>
            {waiting > 0 && (
              <span className="count" aria-hidden="true" title={`${waiting} waiting`}>
                {waiting}
              </span>
            )}
          </NavLink>
          <NavLink to="/brief">
            <span className="glyph" aria-hidden="true">{"◉"}</span>
            <span className="label">Brief</span>
          </NavLink>
          <NavLink to="/notifications">
            <span className="glyph" aria-hidden="true">{"●"}</span>
            <span className="label">Notifications</span>
          </NavLink>
          {isAdmin && (
            <NavLink to="/admin">
              <span className="glyph" aria-hidden="true">{"⚙"}</span>
              <span className="label">Admin</span>
            </NavLink>
          )}
        </nav>
      </aside>

      <div className="workspace-pane">
        <header className="topbar">
          <button type="button" className="palette-trigger" onClick={openPalette} aria-label="Search or run a command" aria-keyshortcuts="Control+K Meta+K">
            <span>Search or run a command</span>
            <kbd>Ctrl K</kbd>
          </button>
          <span className="who">
            {identity?.userId} ({identity?.tenantId}, {identity?.role})
          </span>
          <button type="button" className="ghost" onClick={signOut}>
            Sign out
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
        <Outlet />
      </div>
      {palette && <CommandPalette commands={commands} onClose={() => setPalette(false)} />}
    </div>
  );
}
