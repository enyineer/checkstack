/**
 * Kiosk (wall) mode: `?kiosk` on a route that declares `kiosk: true` renders
 * the page without chrome in a forced dark theme. Pages read the mode to
 * switch to their wall rendering. The shell provides the context.
 */
import { createRegisteredContext } from "./registered-context";
import { useContext } from "react";

/** URL param that turns kiosk mode on (any value). */
export const KIOSK_PARAM = "kiosk";

export interface KioskMode {
  active: boolean;
  /** Leave kiosk mode (removes the param). */
  exit: () => void;
}

const INACTIVE: KioskMode = {
  active: false,
  exit: () => {
    // Nothing to exit outside kiosk mode.
  },
};

export const KioskContext = createRegisteredContext<KioskMode>(
  "frontend-api.KioskContext",
  INACTIVE);

/** Whether the page renders in kiosk mode, and how to leave it. */
export function useKioskMode(): KioskMode {
  return useContext(KioskContext);
}

/** Kiosk mode is on only when the route supports it and the param is set. */
export function isKioskActive({
  routeSupportsKiosk,
  params,
}: {
  routeSupportsKiosk: boolean;
  params: URLSearchParams;
}): boolean {
  return routeSupportsKiosk && params.has(KIOSK_PARAM);
}
