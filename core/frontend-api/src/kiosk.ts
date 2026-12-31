/**
 * Kiosk (wall) mode: `?kiosk` on a route that declares `kiosk: true` renders
 * the page without chrome in a forced dark theme. Pages read the mode to
 * switch to their wall rendering. The shell provides the context.
 */
import { createRegisteredContext } from "./registered-context";
import { useContext, useEffect, useState, type CSSProperties } from "react";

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

/** The width a wall screen is designed for; a wider screen shows it larger. */
export const WALL_DESIGN_WIDTH_PX = 1280;
/** Past this the wall stops growing (a video wall, not a TV). */
const WALL_MAX_ZOOM = 4;

/**
 * How much larger a wall screen is drawn: 1 up to {@link WALL_DESIGN_WIDTH_PX},
 * then in step with the width. A TV reports 1920 px or more but is read from
 * across a room, where normal page text is far too small.
 */
export function wallZoom({ width }: { width: number }): number {
  const zoom = width / WALL_DESIGN_WIDTH_PX;
  return Math.round(Math.min(WALL_MAX_ZOOM, Math.max(1, zoom)) * 100) / 100;
}

/**
 * The style that draws a wall at {@link wallZoom}: put it on the element that
 * holds the wall's content. Inside it a viewport height must be divided by the
 * zoom, which `var(--wall-zoom, 1)` holds: `calc(100dvh / var(--wall-zoom, 1))`.
 */
export function useWallZoomStyle(): CSSProperties {
  const [zoom, setZoom] = useState(() => wallZoom({ width: globalThis.innerWidth }));
  useEffect(() => {
    const update = () => setZoom(wallZoom({ width: globalThis.innerWidth }));
    update();
    globalThis.addEventListener("resize", update);
    return () => globalThis.removeEventListener("resize", update);
  }, []);
  return zoom === 1 ? {} : ({ zoom, "--wall-zoom": zoom } as CSSProperties);
}
