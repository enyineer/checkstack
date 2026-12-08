import { useMemo, useSyncExternalStore } from "react";
import { useLocation } from "react-router";
import {
  matchRouteId,
  pluginRegistry,
  type AppRoute,
} from "@checkstack/frontend-api";
import { IA_SETTINGS } from "@checkstack/common";

const subscribe = (onChange: () => void) => pluginRegistry.subscribe(onChange);
// `getAllRoutes()` is memoized per registry version, so it is a stable
// snapshot between changes (as useSyncExternalStore requires).
const getRoutes = () => pluginRegistry.getAllRoutes();

/** The registered routes, re-read whenever a plugin (un)registers. */
export function useAppRoutes(): AppRoute[] {
  return useSyncExternalStore(subscribe, getRoutes);
}

/** The route the current URL renders, as the shell needs it. */
export interface CurrentRoute {
  /** Matched plugin route (undefined on shell pages: Home, landings). */
  route: AppRoute | undefined;
  params: Record<string, string>;
  pathname: string;
  /** Scope controls the page uses. */
  scope: { environment: boolean; time: boolean };
  /** Supports `?kiosk`. */
  kiosk: boolean;
  /** A Settings page (time range and freshness are hidden there). */
  isSettings: boolean;
}

/** Scope + kiosk for the shell's own pages (no plugin route). */
export function shellPageTraits({ pathname }: { pathname: string }): {
  scope: { environment: boolean; time: boolean };
  kiosk: boolean;
} {
  // Home ("/") supports wall mode; landings and Settings use the
  // environment picker only.
  return {
    scope: { environment: true, time: false },
    kiosk: pathname === "/" || pathname === "",
  };
}

export function useCurrentRoute(): CurrentRoute {
  const { pathname } = useLocation();
  const routes = useAppRoutes();
  return useMemo(() => {
    const match = matchRouteId({ pathname, routes });
    const route =
      match === undefined
        ? undefined
        : routes.find((candidate) => candidate.id === match.routeId);
    const isSettings =
      pathname === IA_SETTINGS.landing ||
      pathname.startsWith(`${IA_SETTINGS.landing}/`);
    if (route === undefined) {
      return {
        route: undefined,
        params: {},
        pathname,
        ...shellPageTraits({ pathname }),
        isSettings,
      };
    }
    return {
      route,
      params: match?.params ?? {},
      pathname,
      scope: isSettings ? { ...route.scope, time: false } : route.scope,
      kiosk: route.kiosk,
      isSettings,
    };
  }, [pathname, routes]);
}
