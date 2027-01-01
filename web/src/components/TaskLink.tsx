import { useCallback, type MouseEvent, type ReactNode } from "react";
import { Link, matchPath, useLocation, useNavigate } from "react-router-dom";

/** The screens that show the inspector drawer beside their list. */
const DRAWER_SCREENS = ["/tasks", "/approvals", "/notifications"];

export const hostsDrawer = (pathname: string): boolean => DRAWER_SCREENS.some((p) => matchPath({ path: p, end: true }, pathname) !== null);

/**
 * useOpenTask opens a task in the drawer of the current screen by putting
 * `?task=<id>` in the URL, so that the back button and a copied link work.
 * On a screen without a drawer it goes to the task's own page.
 */
export function useOpenTask() {
  const location = useLocation();
  const navigate = useNavigate();
  return useCallback(
    (id: string | null, opts: { replace?: boolean } = {}) => {
      if (id !== null && !hostsDrawer(location.pathname)) {
        navigate(`/tasks/${id}`);
        return;
      }
      const params = new URLSearchParams(location.search);
      if (id === null) params.delete("task");
      else params.set("task", id);
      const search = params.toString();
      navigate({ pathname: location.pathname, search: search ? `?${search}` : "" }, { replace: opts.replace });
    },
    [location.pathname, location.search, navigate],
  );
}

/**
 * A link to a task. Its address is the task's own page, so it can be copied
 * or opened in a new tab; a plain click opens the task in the drawer.
 */
export default function TaskLink({ id, children, className }: { id: string; children: ReactNode; className?: string }) {
  const open = useOpenTask();
  const location = useLocation();
  function onClick(e: MouseEvent<HTMLAnchorElement>) {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || !hostsDrawer(location.pathname)) return;
    e.preventDefault();
    open(id);
  }
  return (
    <Link to={`/tasks/${id}`} onClick={onClick} className={className} data-task-link={id}>
      {children}
    </Link>
  );
}
