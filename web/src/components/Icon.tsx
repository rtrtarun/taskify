import type { ReactNode } from "react";
import type { Priority, TaskStatus } from "../api/tasks";

/**
 * One family of 1.5px stroke icons on a 16px grid. Every icon is decoration:
 * the word beside it carries the meaning, so each one is hidden from
 * assistive technology.
 */
const PATHS: Record<string, ReactNode> = {
  tasks: (
    <>
      <path d="M6 4h7.5M6 8h7.5M6 12h7.5" />
      <circle cx="3" cy="4" r=".6" />
      <circle cx="3" cy="8" r=".6" />
      <circle cx="3" cy="12" r=".6" />
    </>
  ),
  approvals: (
    <>
      <path d="M8 1.75l5.25 2v4c0 3.2-2.3 5.4-5.25 6.5C5.05 13.15 2.75 10.95 2.75 7.75v-4z" />
      <path d="M5.6 8l1.7 1.7 3.2-3.4" />
    </>
  ),
  brief: (
    <>
      <rect x="3" y="2" width="10" height="12" rx="1.5" />
      <path d="M5.5 5.5h5M5.5 8h5M5.5 10.5h3" />
    </>
  ),
  bell: (
    <>
      <path d="M4 11.5V7.25a4 4 0 118 0v4.25l1 1.25H3z" />
      <path d="M6.5 14a1.6 1.6 0 003 0" />
    </>
  ),
  admin: (
    <>
      <path d="M2.5 4.5h6M11.5 4.5h2M2.5 11.5h2M7.5 11.5h6" />
      <circle cx="10" cy="4.5" r="1.5" />
      <circle cx="6" cy="11.5" r="1.5" />
    </>
  ),
  search: (
    <>
      <circle cx="7" cy="7" r="4.25" />
      <path d="M10.25 10.25L13.5 13.5" />
    </>
  ),
  plus: <path d="M8 3v10M3 8h10" />,
  panel: (
    <>
      <rect x="2" y="2.75" width="12" height="10.5" rx="1.75" />
      <path d="M6 2.75v10.5" />
    </>
  ),
  list: <path d="M2.5 4h11M2.5 8h11M2.5 12h11" />,
  board: (
    <>
      <rect x="2" y="2.5" width="3.5" height="11" rx="1" />
      <rect x="6.25" y="2.5" width="3.5" height="7" rx="1" />
      <rect x="10.5" y="2.5" width="3.5" height="9" rx="1" />
    </>
  ),
  back: <path d="M9.5 4.5L6 8l3.5 3.5" />,
  clock: (
    <>
      <circle cx="8" cy="8" r="5.75" />
      <path d="M8 4.75V8l2.25 1.5" />
    </>
  ),
  check: <path d="M3.5 8.5l3 3 6-6.5" />,
  flag: <path d="M3.5 14V2.5M3.5 3h7.75l-1.75 3 1.75 3H3.5" />,
  signout: (
    <>
      <path d="M6.5 2.75H4c-.7 0-1.25.55-1.25 1.25v8c0 .7.55 1.25 1.25 1.25h2.5" />
      <path d="M10 5l3 3-3 3M13 8H6.5" />
    </>
  ),
  alert: (
    <>
      <circle cx="8" cy="8" r="5.75" />
      <path d="M8 5v3.5M8 10.75v.25" />
    </>
  ),
  lock: (
    <>
      <rect x="3.5" y="7" width="9" height="6.5" rx="1.2" />
      <path d="M5.5 7V5.25a2.5 2.5 0 015 0V7" />
    </>
  ),
  close: <path d="M4 4l8 8M12 4l-8 8" />,
  menu: <path d="M2.5 4.5h11M2.5 8h11M2.5 11.5h11" />,
  graph: (
    <>
      <rect x="1.75" y="6" width="4" height="4" rx="1" />
      <rect x="10.25" y="2" width="4" height="4" rx="1" />
      <rect x="10.25" y="10" width="4" height="4" rx="1" />
      <path d="M5.75 8h2.25M8 4v8M8 4h2.25M8 12h2.25" />
    </>
  ),
  expand: <path d="M9.5 2.75h3.75V6.5M13.25 2.75L8.5 7.5M6.5 13.25H2.75V9.5M2.75 13.25L7.5 8.5" />,
  chevron: <path d="M4.5 6.5L8 10l3.5-3.5" />,
  up: <path d="M4.5 9.5L8 6l3.5 3.5" />,
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, className = "i" }: { name: IconName; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {PATHS[name]}
    </svg>
  );
}

/** The mark of the app: a checked box with a filled corner. */
export function BrandMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      <rect x="2.75" y="2.75" width="14.5" height="14.5" rx="3.5" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M6.5 10.2l2.3 2.3 4.7-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <rect x="13" y="13" width="5.5" height="5.5" rx="1.4" fill="currentColor" />
    </svg>
  );
}

/**
 * Each state has its own shape, so colour is never the only signal: a ring
 * (to do), a half-filled ring (in progress), a struck ring (blocked), a
 * filled check (completed), and a box (archived).
 */
export function StatusIcon({ status }: { status: TaskStatus | string }) {
  let shape: ReactNode;
  switch (status) {
    case "in_progress":
      shape = (
        <>
          <circle cx="8" cy="8" r="5.5" className="stroke" />
          <path d="M8 4.75a3.25 3.25 0 010 6.5z" className="fill" />
        </>
      );
      break;
    case "blocked":
      shape = (
        <>
          <circle cx="8" cy="8" r="5.5" className="stroke" />
          <path d="M4.4 11.6l7.2-7.2" className="stroke" />
        </>
      );
      break;
    case "completed":
      shape = (
        <>
          <circle cx="8" cy="8" r="6.25" className="fill" />
          <path d="M5.4 8.2l1.8 1.8 3.4-3.7" className="knock" />
        </>
      );
      break;
    case "archived":
      shape = (
        <>
          <rect x="2.5" y="3" width="11" height="3" rx=".8" className="stroke" />
          <path d="M3.5 6v5.75c0 .4.35.75.75.75h7.5c.4 0 .75-.35.75-.75V6M6.5 8.75h3" className="stroke" />
        </>
      );
      break;
    default:
      shape = <circle cx="8" cy="8" r="5.5" className="stroke" />;
  }
  return (
    <svg className={`st st-${status}`} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {shape}
    </svg>
  );
}

/**
 * Priority as signal bars: three bars for high, two for medium, one for low.
 * Critical is a filled square with an exclamation mark, the only priority in
 * red.
 */
export function PrioritySignal({ priority }: { priority: Priority | string }) {
  if (priority === "p1_critical") {
    return (
      <svg className="sig" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
        <rect x="2" y="2" width="12" height="12" rx="2.5" className="fill" />
        <path d="M8 4.75v4" className="knock" />
        <circle cx="8" cy="11.1" r="1" className="knock-fill" />
      </svg>
    );
  }
  const lit = priority === "p2_high" ? 3 : priority === "p3_medium" ? 2 : 1;
  const bars: [number, number, number][] = [
    [2.5, 9, 4.5],
    [6.75, 6, 7.5],
    [11, 2.5, 11],
  ];
  return (
    <svg className="sig" viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {bars.map(([x, y, h], i) => (
        <rect key={x} x={x} y={y} width="2.5" height={h} rx=".6" className={i < lit ? "fill" : "fill dim"} />
      ))}
    </svg>
  );
}

/** Two letters for a person or an agent. Agents are drawn square, people round. */
export function Avatar({ id }: { id: string | null | undefined }) {
  if (!id) return null;
  const agent = id.startsWith("agent:");
  const name = id.replace(/^(agent:|usr_)/, "");
  const parts = name.split(/[_\s-]+/).filter(Boolean);
  const letters = (parts.length > 1 ? parts[0][0] + parts[1][0] : name.slice(0, 2)).toUpperCase();
  return (
    <span className={agent ? "avatar agent" : "avatar"} aria-hidden="true">
      {letters}
    </span>
  );
}
