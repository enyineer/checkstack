import { useSyncExternalStore } from "react";

/**
 * Matches everything BELOW Tailwind's `md` (768px).
 *
 * This must stay in lock-step with the app shell's layout breakpoint: the
 * navbar hamburger is `md:hidden` and the sidebar rail is `hidden md:flex`, so
 * "the shell is in its mobile layout" means `< md`. When this query used `sm`
 * (640px) instead, the 641-767px range rendered the mobile hamburger while
 * `useIsMobile()` still reported `false`, so the chrome menus (user, help,
 * notifications) opened as desktop popovers inside a mobile layout.
 */
const MOBILE_BREAKPOINT_QUERY = "(max-width: 767px)";

const mobileQuery = (): MediaQueryList | undefined =>
  globalThis.matchMedia?.(MOBILE_BREAKPOINT_QUERY);

function subscribe(onChange: () => void): () => void {
  const query = mobileQuery();
  query?.addEventListener("change", onChange);
  return () => query?.removeEventListener("change", onChange);
}

/**
 * Right from the first render. Starting with "not mobile" and correcting it
 * after mount replaces the control a menu opens from, and a press that lands
 * in between is lost.
 */
export function useIsMobile(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => mobileQuery()?.matches ?? false,
    () => false,
  );
}
