import { useQueryClient } from "@tanstack/react-query";
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type FocusEvent, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { STATUS_LABEL, type TaskStatus } from "../api/tasks";
import { defaultPick, PICKER_STATES, setTaskState, type TaskRef } from "../hooks/useTaskActions";
import { describeError } from "./ErrorMessage";
import { quoteAttr } from "./format";
import { StatusIcon } from "./Icon";

/**
 * One place for the two task actions that every screen shares: the
 * five-state picker (E) and block with a reason (B). A screen asks for
 * them with useTaskActions; this provider draws the popover next to the
 * control that asked, runs the change, and tells the result in a toast.
 */
export type PickerMode = "pick" | "block";

interface Target {
  task: TaskRef;
  anchor: HTMLElement | null;
  mode: PickerMode;
}

interface Toast {
  id: number;
  ok: boolean;
  text: string;
}

interface TaskActions {
  /** Opens the picker for a task, next to the control that asked (or the state button of the task). */
  openPicker: (task: TaskRef, anchor?: HTMLElement | null, mode?: PickerMode) => void;
  /** Shows a short message in the toast area. */
  notify: (text: string, ok?: boolean) => void;
}

const TaskActionsContext = createContext<TaskActions>({ openPicker: () => {}, notify: () => {} });

export const useTaskActions = (): TaskActions => useContext(TaskActionsContext);

/** The control that opens the picker for a task: its row's state button, or the drawer's. */
export function stateAnchor(id: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[data-state-for="${quoteAttr(id)}"]`);
}

export function TaskActionsProvider({ children }: { children: ReactNode }) {
  const [target, setTarget] = useState<Target | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(1);

  const notify = useCallback((text: string, ok = true) => {
    const id = next.current++;
    setToasts((t) => [...t.slice(-2), { id, ok, text }]);
    window.setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), ok ? 5000 : 9000);
  }, []);

  const openPicker = useCallback((task: TaskRef, anchor?: HTMLElement | null, mode: PickerMode = "pick") => {
    setTarget({ task, anchor: anchor ?? stateAnchor(task.id), mode });
  }, []);

  const qc = useQueryClient();
  const run = useCallback(
    async (task: TaskRef, to: TaskStatus, reason?: string) => {
      const label = STATUS_LABEL[to];
      try {
        const t = await setTaskState({ task, to, reason });
        notify(to === "blocked" ? `Blocked "${task.title}": ${reason}` : `"${task.title}" is now ${STATUS_LABEL[t.status] ?? label}.`);
      } catch (err) {
        notify(`"${task.title}" was not moved to ${label}. ${describeError(err)}`, false);
      } finally {
        void qc.invalidateQueries({ queryKey: ["tasks"] });
      }
    },
    [notify, qc],
  );

  const value = useMemo(() => ({ openPicker, notify }), [openPicker, notify]);

  return (
    <TaskActionsContext.Provider value={value}>
      {children}
      {target && <StatePicker key={`${target.task.id}:${target.mode}`} target={target} onClose={() => setTarget(null)} run={run} />}
      <ul className="toasts" aria-live="polite" aria-label="Messages">
        {toasts.map((t) => (
          <li key={t.id} role={t.ok ? undefined : "alert"} className={t.ok ? "toast" : "toast error"}>
            {t.text}
          </li>
        ))}
      </ul>
    </TaskActionsContext.Provider>
  );
}

/** Where the popover goes: under its anchor, kept inside the window. */
function placeUnder(anchor: HTMLElement | null, width: number): { top: number; left: number } {
  const vw = window.innerWidth;
  if (!anchor || !anchor.isConnected) return { top: Math.round(window.innerHeight * 0.2), left: Math.max(8, Math.round((vw - width) / 2)) };
  const r = anchor.getBoundingClientRect();
  const left = Math.min(Math.max(8, r.left), Math.max(8, vw - width - 8));
  const below = r.bottom + 4;
  const top = below + 260 > window.innerHeight ? Math.max(8, r.top - 264) : below;
  return { top: Math.round(top), left: Math.round(left) };
}

interface PickerProps {
  target: Target;
  onClose: () => void;
  run: (task: TaskRef, to: TaskStatus, reason?: string) => Promise<void>;
}

function StatePicker({ target, onClose, run: runChange }: PickerProps) {
  const { task, anchor } = target;
  const [mode, setMode] = useState<PickerMode>(target.mode);
  const [reason, setReason] = useState("");
  const box = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState(() => placeUnder(anchor, 248));
  const first = defaultPick(task);

  useLayoutEffect(() => {
    setPos(placeUnder(anchor, 248));
  }, [anchor, mode]);

  // Focus goes into the popover: the default state, or the reason field.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const want = mode === "block" ? el.querySelector<HTMLElement>("input") : el.querySelector<HTMLElement>(`[data-state="${first}"]`);
    want?.focus();
  }, [mode, first]);

  function close(returnFocus = true) {
    onClose();
    if (returnFocus && anchor?.isConnected) anchor.focus();
  }

  function run(to: TaskStatus, why?: string) {
    void runChange(task, to, why);
    close();
  }

  // A press outside the popover closes it.
  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (box.current && !box.current.contains(e.target as Node)) onClose();
    }
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [onClose]);

  function pick(to: TaskStatus) {
    if (to === task.status) return close();
    if (to === "blocked") return setMode("block");
    run(to);
  }

  function onMenuKey(e: ReactKeyboardEvent<HTMLDivElement>) {
    const items = Array.from(box.current?.querySelectorAll<HTMLElement>("[role='menuitemradio']") ?? []);
    const at = items.indexOf(document.activeElement as HTMLElement);
    const n = Number(e.key);
    if (n >= 1 && n <= PICKER_STATES.length) {
      e.preventDefault();
      pick(PICKER_STATES[n - 1]);
    } else if (e.key === "ArrowDown" || e.key === "j") {
      e.preventDefault();
      items[(at + 1) % items.length]?.focus();
    } else if (e.key === "ArrowUp" || e.key === "k") {
      e.preventDefault();
      items[(at - 1 + items.length) % items.length]?.focus();
    } else if (e.key === "Home") {
      e.preventDefault();
      items[0]?.focus();
    } else if (e.key === "End") {
      e.preventDefault();
      items[items.length - 1]?.focus();
    } else if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Tab") {
      close(false);
    } else if (e.key.length === 1) {
      // Other letters stay with the popover, so that they do not act on the page behind it.
      e.preventDefault();
    }
  }

  function submitBlock(e: FormEvent) {
    e.preventDefault();
    if (reason.trim() === "") return;
    run("blocked", reason.trim());
  }

  const style = { top: pos.top, left: pos.left };
  const onBlur = (e: FocusEvent) => {
    const to = e.relatedTarget as Node | null;
    if (to !== null && !box.current?.contains(to)) close(false);
  };

  if (mode === "block") {
    return (
      <div ref={box} className="popover block-prompt glass-strong" style={style} data-popover onBlur={onBlur}>
        <form
          role="dialog"
          aria-label={`Block ${task.title}`}
          onSubmit={submitBlock}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              close();
            }
          }}
        >
          <label>
            Why is it blocked?
            <input value={reason} onChange={(e) => setReason(e.target.value)} required maxLength={500} placeholder="Waiting for the vendor" />
          </label>
          <p className="hint">The reason is added to the task as a comment.</p>
          <div className="row">
            <button type="submit" disabled={reason.trim() === ""}>
              Block task
            </button>
            <button type="button" className="ghost" onClick={() => close()}>
              Cancel
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <div
      ref={box}
      className="popover state-picker glass-strong"
      style={style}
      data-popover
      role="menu"
      aria-label={`Set the state of ${task.title}`}
      onKeyDown={onMenuKey}
      onBlur={onBlur}
    >
      <p className="popover-cap" aria-hidden="true">
        Set state
      </p>
      {PICKER_STATES.map((s, i) => (
        <button
          key={s}
          type="button"
          role="menuitemradio"
          aria-checked={s === task.status}
          aria-keyshortcuts={String(i + 1)}
          data-state={s}
          tabIndex={s === first ? 0 : -1}
          onClick={() => pick(s)}
        >
          <StatusIcon status={s} />
          <span className="name">{STATUS_LABEL[s]}</span>
          {s === task.status && <span className="now">now</span>}
          <kbd aria-hidden="true">{i + 1}</kbd>
        </button>
      ))}
    </div>
  );
}
