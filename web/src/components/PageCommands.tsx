import { createContext, useContext, useEffect, useId, useRef, type ReactNode } from "react";
import type { Command } from "./CommandPalette";

/**
 * Screens add their own commands to the palette (act on the selected task,
 * approve the focused proposal). The commands are kept outside React state:
 * the palette reads them when it opens, so a screen that registers on each
 * render causes no extra render.
 */
interface Registry {
  set: (owner: string, commands: Command[]) => void;
  remove: (owner: string) => void;
  all: () => Command[];
}

const noop: Registry = { set: () => {}, remove: () => {}, all: () => [] };
const PageCommandsContext = createContext<Registry>(noop);

export function PageCommandsProvider({ children, registry }: { children: ReactNode; registry: Registry }) {
  return <PageCommandsContext.Provider value={registry}>{children}</PageCommandsContext.Provider>;
}

/** A registry for the provider. The commands of the newest owner come first. */
export function useCommandRegistry(): Registry {
  const map = useRef(new Map<string, Command[]>());
  const registry = useRef<Registry | null>(null);
  if (registry.current === null) {
    registry.current = {
      set: (owner, commands) => {
        map.current.set(owner, commands);
      },
      remove: (owner) => {
        map.current.delete(owner);
      },
      all: () => [...map.current.values()].reverse().flat(),
    };
  }
  return registry.current;
}

/** usePageCommands puts these commands in the palette while the screen is shown. */
export function usePageCommands(commands: Command[]): void {
  const registry = useContext(PageCommandsContext);
  const owner = useId();
  useEffect(() => {
    registry.set(owner, commands);
  });
  useEffect(() => () => registry.remove(owner), [registry, owner]);
}
