import { useEffect, useRef } from "react";

/** True for an element that takes typed text: a field, a list box, or an editable region. */
export function isTypingTarget(el: EventTarget | null): boolean {
  if (typeof HTMLElement === "undefined" || !(el instanceof HTMLElement)) return false;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) || el.isContentEditable;
}

/**
 * The `g` chord (g then t, a, b, or n goes to a page). While it waits for
 * its second key, the one-letter shortcuts of the screens do nothing, so
 * that "g a" never approves and "g b" never blocks.
 */
export const chord = { at: 0 };
export const CHORD_MS = 1200;
export const chordPending = (): boolean => chord.at !== 0 && Date.now() - chord.at < CHORD_MS;

/**
 * shouldIgnoreKey says when a one-letter shortcut must do nothing: a modifier
 * is held, a field has focus, a popover or a modal dialog has the key, or
 * another handler already used it.
 */
export function shouldIgnoreKey(e: KeyboardEvent): boolean {
  if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return true;
  if (chordPending()) return true;
  if (isTypingTarget(e.target) || isTypingTarget(document.activeElement)) return true;
  const el = e.target instanceof Element ? e.target : null;
  if (el?.closest("[data-popover]")) return true;
  if (document.querySelector('[aria-modal="true"]')) return true;
  return false;
}

/** The name a binding uses for a key: "j", "enter", "escape", "1". */
export const keyName = (e: KeyboardEvent): string => e.key.toLowerCase();

export type KeyBindings = Record<string, ((e: KeyboardEvent) => void) | undefined>;

/**
 * useHotkeys calls the binding for each key pressed on the page, unless
 * shouldIgnoreKey says to leave the key alone. A binding that runs takes the
 * key: the browser does nothing more with it.
 */
export function useHotkeys(bindings: KeyBindings, enabled = true): void {
  const current = useRef(bindings);
  useEffect(() => {
    current.current = bindings;
  });
  useEffect(() => {
    if (!enabled) return;
    function onKey(e: KeyboardEvent) {
      if (shouldIgnoreKey(e)) return;
      const name = keyName(e);
      // Enter on a link or a button keeps its own meaning.
      if (name === "enter" && isActivatable(e.target)) return;
      const run = current.current[name];
      if (!run) return;
      e.preventDefault();
      run(e);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enabled]);
}

/** True when the key's target is a link or a button, which Enter already works. */
export function isActivatable(el: EventTarget | null): boolean {
  return el instanceof Element && el.closest("a[href], button, [role='button'], summary") !== null;
}
