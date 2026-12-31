import { iaNodeLanding, IaNodes } from "@checkstack/common";

/** Shell pages with counts per environment: Home, and the landings with stats. */
const ENVIRONMENT_PAGES: ReadonlySet<string | undefined> = new Set([
  "",
  "/",
  iaNodeLanding(IaNodes.monitors),
  iaNodeLanding(IaNodes.explore),
]);

/** Scope controls and kiosk mode of the shell's own pages (no plugin route). */
export function shellPageTraits({ pathname }: { pathname: string }): {
  scope: { environment: boolean; time: boolean };
  kiosk: boolean;
} {
  return {
    scope: { environment: ENVIRONMENT_PAGES.has(pathname), time: false },
    // Home supports wall mode.
    kiosk: pathname === "/" || pathname === "",
  };
}
