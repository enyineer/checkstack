import { useEffect, useMemo, useRef } from "react";
import { useLocation } from "react-router";
import {
  SidebarModeSlot,
  useSlotExtensions,
  type Extension,
} from "@checkstack/frontend-api";
import { SHELL_MAIN_ID } from "@checkstack/ui/host";
import { nextBackTo, resolveSidebarMode } from "./Sidebar.logic";

const BACK_TO_KEY = "checkstack.sidebar.back-to.v1";

/** A stored location is only trusted when it is a same-origin app path. */
function readBackTo(): string | undefined {
  try {
    const raw = globalThis.sessionStorage?.getItem(BACK_TO_KEY);
    if (raw && raw.startsWith("/") && !raw.startsWith("//")) return raw;
  } catch {
    // sessionStorage unavailable: the in-memory ref is enough.
  }
  return undefined;
}

function writeBackTo(value: string): void {
  try {
    globalThis.sessionStorage?.setItem(BACK_TO_KEY, value);
  } catch {
    // Storage unavailable: keep the in-memory value.
  }
}

export interface ActiveSidebarMode {
  /** The slot extension that owns the current URL, or undefined (app sidebar). */
  extension: Extension<typeof SidebarModeSlot> | undefined;
  /** The "Back to app" target (last non-mode location, else Home). */
  backTo: string;
}

/**
 * Which sidebar mode (if any) the URL is in, and where "Back to app" leads.
 * The last location outside every mode is remembered (session storage, so a
 * reload on a settings page still goes back). When the mode changes, focus
 * moves to the page: the link that triggered the change has just unmounted
 * and focus would otherwise fall to the document body.
 */
export function useActiveSidebarMode(): ActiveSidebarMode {
  const extensions = useSlotExtensions(SidebarModeSlot);
  const { pathname, search, hash } = useLocation();
  const modes = useMemo(
    () =>
      extensions.flatMap((extension) =>
        extension.metadata?.pathPrefix
          ? [{ pathPrefix: extension.metadata.pathPrefix, extension }]
          : [],
      ),
    [extensions],
  );
  const active = resolveSidebarMode({ pathname, modes });
  // `null` = not read from storage yet (read once, lazily).
  const previous = useRef<string | undefined | null>(null);
  if (previous.current === null) previous.current = readBackTo();
  const backTo = nextBackTo({
    pathname,
    current: `${pathname}${search}${hash}`,
    previous: previous.current ?? undefined,
    modes,
  });
  useEffect(() => {
    previous.current = backTo;
    writeBackTo(backTo);
  }, [backTo]);

  const activeId = active?.extension.id;
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    document
      .querySelector<HTMLElement>(`#${SHELL_MAIN_ID}`)
      ?.focus({ preventScroll: true });
  }, [activeId]);

  return { extension: active?.extension, backTo };
}
