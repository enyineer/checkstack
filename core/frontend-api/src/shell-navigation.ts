/**
 * Shell navigation reveal: a feature (the guided tour's "Show me where") asks
 * the shell to bring a navigation entry into view. On a phone the sidebar
 * lives in a closed drawer and a nav group can be folded, so the entry has no
 * layout box until the shell opens the drawer and unfolds the group. The shell
 * provides the context; a feature never imports shell internals.
 */
import { createRegisteredContext } from "./registered-context";
import { useContext } from "react";

/** Prefix of every sidebar anchor (`navAnchor(...)` in `@checkstack/common`). */
export const NAV_ANCHOR_PREFIX = "nav:";

/** Whether an anchor names a navigation entry (and so can be revealed). */
export function isNavAnchor({ anchor }: { anchor: string }): boolean {
  return anchor.startsWith(NAV_ANCHOR_PREFIX);
}

/** A pending request to reveal one navigation entry. */
export interface NavRevealRequest {
  /** The `data-tour` anchor of the entry, e.g. `nav:route:incident.list`. */
  anchor: string;
  /** Distinguishes two requests for the same anchor. */
  nonce: number;
}

export interface ShellNavigation {
  /** Whether the mobile navigation drawer is open. */
  mobileNavOpen: boolean;
  /**
   * The active reveal request, until it is cleared. The sidebar unfolds the
   * group holding the entry (and shows the full list instead of the rail)
   * while a request is active.
   */
  reveal: NavRevealRequest | undefined;
  /**
   * Make the entry visible: open the mobile drawer when the sidebar is one,
   * unfold the group that holds the entry. A no-op for an anchor that is not a
   * navigation anchor.
   */
  revealNavEntry: (props: { anchor: string }) => void;
  /** End the reveal; closes the drawer if the reveal opened it. */
  clearReveal: () => void;
}

const NOT_AVAILABLE: ShellNavigation = {
  mobileNavOpen: false,
  reveal: undefined,
  revealNavEntry: () => {
    // Outside the shell (a story, a test) there is nothing to reveal.
  },
  clearReveal: () => {
    // Nothing was revealed.
  },
};

export const ShellNavigationContext = createRegisteredContext<ShellNavigation>(
  "frontend-api.ShellNavigationContext",
  NOT_AVAILABLE);

/** The shell's navigation reveal capability. */
export function useShellNavigation(): ShellNavigation {
  return useContext(ShellNavigationContext);
}

/**
 * The route / node id a reveal request targets, for the sidebar to find the
 * group that holds it. `nav:route:<id>` is a child entry (inside a foldable
 * group); `nav:node:<id>` and `nav:settings:*` are never folded away.
 */
export function revealTarget({
  anchor,
}: {
  anchor: string;
}): { kind: "route" | "node" | "settings"; id: string } | undefined {
  if (!isNavAnchor({ anchor })) return undefined;
  const [kind, ...rest] = anchor.slice(NAV_ANCHOR_PREFIX.length).split(":");
  if (kind !== "route" && kind !== "node" && kind !== "settings") {
    return undefined;
  }
  const id = rest.join(":");
  return id === "" ? undefined : { kind, id };
}
