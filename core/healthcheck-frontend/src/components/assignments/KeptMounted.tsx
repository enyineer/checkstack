import React from "react";
import { createPortal } from "react-dom";

export interface KeptMountedProps {
  /** Every key whose content stays mounted (e.g. each system opened once). */
  keys: ReadonlyArray<string>;
  /** The key shown in `target`; every other key stays mounted but hidden. */
  activeKey: string | undefined;
  /** Where the active key's content is shown (e.g. a placeholder in a sheet). */
  target: HTMLElement | null;
  render: (key: string) => React.ReactNode;
}

/**
 * Keeps per-key content MOUNTED while it moves between a visible target and
 * a hidden holder. Each key renders through a portal into its own detached
 * container that is never replaced, so React never remounts it; only the
 * container's DOM node moves. Used for plugin sections of the per-system
 * sheet: their unsaved parts must survive "Done" until the page's Save.
 */
export function KeptMounted({ keys, activeKey, target, render }: KeptMountedProps): React.ReactElement {
  const containers = React.useRef(new Map<string, HTMLDivElement>());
  const holder = React.useRef<HTMLDivElement>(null);

  const containerFor = (key: string): HTMLDivElement => {
    let container = containers.current.get(key);
    if (!container) {
      container = document.createElement("div");
      containers.current.set(key, container);
    }
    return container;
  };
  for (const key of containers.current.keys()) {
    if (!keys.includes(key)) containers.current.delete(key);
  }

  React.useLayoutEffect(() => {
    for (const [key, container] of containers.current) {
      const parent = key === activeKey && target ? target : holder.current;
      if (parent && container.parentElement !== parent) parent.append(container);
    }
  });

  return (
    <div hidden ref={holder} data-kept-mounted="">
      {keys.map((key) => (
        <React.Fragment key={key}>{createPortal(render(key), containerFor(key), key)}</React.Fragment>
      ))}
    </div>
  );
}
