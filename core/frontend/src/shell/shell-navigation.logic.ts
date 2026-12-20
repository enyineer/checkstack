import { isNavAnchor } from "@checkstack/frontend-api";

/**
 * The media query below which the sidebar is the hamburger drawer. Must stay
 * in lock-step with `useIsMobile` (`md`, 768px): from `md` up the sidebar is
 * docked beside the page and needs no drawer.
 */
export const NAV_DRAWER_QUERY = "(max-width: 767px)";

/** What revealing a navigation entry takes. */
export interface RevealPlan {
  /** Record the request (the sidebar unfolds the group that holds the entry). */
  request: boolean;
  /** Open the mobile drawer, which closed. */
  openDrawer: boolean;
}

/**
 * Plan a reveal: a navigation anchor always records a request (the docked
 * sidebar may hold the entry in a folded group); the drawer opens only when
 * the sidebar IS the drawer (a phone) and it is closed. Anything that is not a
 * navigation anchor is not the shell's to reveal. Pure.
 */
export function planReveal({
  anchor,
  drawerLayout,
  drawerOpen,
}: {
  anchor: string;
  drawerLayout: boolean;
  drawerOpen: boolean;
}): RevealPlan {
  if (!isNavAnchor({ anchor })) return { request: false, openDrawer: false };
  return { request: true, openDrawer: drawerLayout && !drawerOpen };
}

/**
 * Whether the reveal ends when the drawer's open state changes to `open`: it
 * does when the person closes the drawer (the entry they were shown is gone
 * from view, so is the highlight). Pure.
 */
export function revealEndsOnDrawerChange({ open }: { open: boolean }): boolean {
  return !open;
}
