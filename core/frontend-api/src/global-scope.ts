/**
 * The global scope: the environment and time range every app page shares,
 * shown in the top bar and kept in the URL (`env`, `from`, `to`, `refresh`) so
 * the address bar is always shareable.
 *
 * This module holds the pure URL codec and the React context/hooks. The shell
 * (core/frontend, inside the router) provides the context; frontend-api needs
 * no react-router dependency.
 */
import { createRegisteredContext } from "./registered-context";
import { useContext, useEffect } from "react";
import {
  RefreshIntervalSchema,
  TimeExpressionSchema,
  type TimeRange,
} from "@checkstack/common";

/**
 * URL params owned by the global scope.
 *
 * @public The query parameters a link needs to carry the scope.
 */
export const SCOPE_PARAMS = {
  environment: "env",
  from: "from",
  to: "to",
  refresh: "refresh",
} as const;

/**
 * `env` value for an explicit "All environments" choice.
 *
 * @public The value of the environment parameter that means all of them.
 */
export const ALL_ENVIRONMENTS = "all";

/** Time range when neither the URL nor the page sets one. */
export const DEFAULT_TIME_RANGE: TimeRange = { from: "now-24h", to: "now" };

/** Auto-refresh (seconds) for relative ranges when nothing sets one. */
export const DEFAULT_REFRESH_SECONDS = 30;

/** Scope values read from the URL. Absent fields were not in the URL. */
export interface ScopeUrlState {
  /** A concrete environment id, or {@link ALL_ENVIRONMENTS}. */
  environment?: string;
  timeRange?: TimeRange;
  refreshSeconds?: number;
}

/**
 * Read the scope params; invalid values are ignored (treated as absent).
 *
 * @public A page that builds or tests a link reads the scope in its address with it.
 */
export function readScopeParams({
  params,
}: {
  params: URLSearchParams;
}): ScopeUrlState {
  const state: ScopeUrlState = {};
  const env = params.get(SCOPE_PARAMS.environment)?.trim();
  if (env) state.environment = env.slice(0, 200);
  const from = TimeExpressionSchema.safeParse(
    params.get(SCOPE_PARAMS.from) ?? "",
  );
  const to = TimeExpressionSchema.safeParse(params.get(SCOPE_PARAMS.to) ?? "");
  if (from.success && to.success) {
    state.timeRange = { from: from.data, to: to.data };
  }
  const refreshRaw = params.get(SCOPE_PARAMS.refresh);
  if (refreshRaw !== null && refreshRaw.trim() !== "") {
    const refresh = RefreshIntervalSchema.safeParse(Number(refreshRaw));
    if (refresh.success) state.refreshSeconds = refresh.data;
  }
  return state;
}

/**
 * Return new params with `patch` applied; other params are kept. A `null`
 * field removes its param.
 *
 * @public A page that builds a link which keeps the scope writes it with this.
 */
export function writeScopeParams({
  params,
  patch,
}: {
  params: URLSearchParams;
  patch: {
    environment?: string | null;
    timeRange?: TimeRange | null;
    refreshSeconds?: number | null;
  };
}): URLSearchParams {
  const next = new URLSearchParams(params);
  if (patch.environment === null) next.delete(SCOPE_PARAMS.environment);
  else if (patch.environment !== undefined) {
    next.set(SCOPE_PARAMS.environment, patch.environment);
  }
  if (patch.timeRange === null) {
    next.delete(SCOPE_PARAMS.from);
    next.delete(SCOPE_PARAMS.to);
  } else if (patch.timeRange !== undefined) {
    next.set(SCOPE_PARAMS.from, patch.timeRange.from);
    next.set(SCOPE_PARAMS.to, patch.timeRange.to);
  }
  if (patch.refreshSeconds === null) next.delete(SCOPE_PARAMS.refresh);
  else if (patch.refreshSeconds !== undefined) {
    next.set(SCOPE_PARAMS.refresh, String(patch.refreshSeconds));
  }
  return next;
}

/**
 * Sticky scope: when the user navigates to a page that uses a control whose
 * param is missing from the new URL, carry the value the user chose over, so
 * links never need to carry scope. Returns the params to `replace` with, or
 * undefined when nothing changes.
 */
export function applyStickyScope({
  params,
  sticky,
  scope,
}: {
  params: URLSearchParams;
  /** The values the user explicitly chose earlier in this session. */
  sticky: ScopeUrlState;
  /** Which controls the target route uses. */
  scope: { environment: boolean; time: boolean };
}): URLSearchParams | undefined {
  const current = readScopeParams({ params });
  const patch: Parameters<typeof writeScopeParams>[0]["patch"] = {};
  if (
    scope.environment &&
    current.environment === undefined &&
    sticky.environment !== undefined
  ) {
    patch.environment = sticky.environment;
  }
  if (scope.time) {
    if (current.timeRange === undefined && sticky.timeRange !== undefined) {
      patch.timeRange = sticky.timeRange;
    }
    if (
      current.refreshSeconds === undefined &&
      sticky.refreshSeconds !== undefined
    ) {
      patch.refreshSeconds = sticky.refreshSeconds;
    }
  }
  if (Object.keys(patch).length === 0) return undefined;
  return writeScopeParams({ params, patch });
}

/** The environment a page should use: URL, else the user's default. */
export function effectiveEnvironmentId({
  urlEnvironment,
  defaultEnvironmentId,
}: {
  urlEnvironment: string | undefined;
  defaultEnvironmentId: string | undefined;
}): string | undefined {
  if (urlEnvironment === ALL_ENVIRONMENTS) return undefined;
  return urlEnvironment ?? defaultEnvironmentId;
}

/** Defaults a page applies when the URL has no time range / refresh. */
export interface GlobalScopeDefaults {
  timeRange?: TimeRange;
  refreshSeconds?: number;
}

/** The global scope as pages read it. */
export interface GlobalScope {
  /** Selected environment, undefined = all environments. */
  environmentId: string | undefined;
  /** The org / user default environment, when one is set. */
  defaultEnvironmentId: string | undefined;
  timeRange: TimeRange;
  /** `timeRange` resolved against {@link GlobalScope.now}. */
  resolved: { start: Date; end: Date };
  /** 0 = off. */
  refreshSeconds: number;
  /** Last refresh tick (whole seconds). Re-resolve relative ranges against it. */
  now: Date;
  /** Set while paused: explicitly, or because the range is absolute. */
  paused: { at: Date } | undefined;
  /** Which values came from the URL rather than a default. */
  explicit: { environment: boolean; timeRange: boolean; refresh: boolean };
  setEnvironment: (params: { environmentId: string | undefined }) => void;
  setTimeRange: (params: { range: TimeRange }) => void;
  setRefresh: (params: { seconds: number }) => void;
  pause: () => void;
  resume: () => void;
  /** Re-resolve `now` (refetch time-scoped queries). */
  refresh: () => void;
}

/** Shell-side handle pages use to register their own defaults. */
export interface GlobalScopeController {
  scope: GlobalScope;
  setPageDefaults: (defaults: GlobalScopeDefaults | undefined) => void;
  /**
   * Report a default environment. The user's own preference wins over the
   * organization default. Reported by plugins (navigation: the user's
   * preference; catalog: the org default), so the shell imports neither.
   */
  reportDefaultEnvironment: (params: {
    source: DefaultEnvironmentSource;
    environmentId: string | undefined;
  }) => void;
}

/** Who reported a default environment. */
export type DefaultEnvironmentSource = "user" | "organization";

/** The default that applies: the user's own, else the organization's. */
export function resolveDefaultEnvironment({
  user,
  organization,
}: {
  user: string | undefined;
  organization: string | undefined;
}): string | undefined {
  return user ?? organization;
}

/**
 * Report a default environment while mounted (see
 * {@link GlobalScopeController.reportDefaultEnvironment}).
 */
export function useReportDefaultEnvironment({
  source,
  environmentId,
}: {
  source: DefaultEnvironmentSource;
  environmentId: string | undefined;
}): void {
  const report = useContext(GlobalScopeContext)?.reportDefaultEnvironment;
  useEffect(() => {
    if (!report) return;
    report({ source, environmentId });
    return () => report({ source, environmentId: undefined });
  }, [report, source, environmentId]);
}

export const GlobalScopeContext = createRegisteredContext<
  GlobalScopeController | undefined
>(
  "frontend-api.GlobalScopeContext",
  undefined);

/** The global scope. Throws outside the app shell. */
export function useGlobalScope(): GlobalScope {
  const controller = useContext(GlobalScopeContext);
  if (controller === undefined) {
    throw new Error("useGlobalScope must be used inside the app shell");
  }
  return controller.scope;
}

/** The global scope, or undefined outside the shell (public renderers). */
export function useGlobalScopeOptional(): GlobalScope | undefined {
  return useContext(GlobalScopeContext)?.scope;
}

/**
 * Register this page's defaults (e.g. a dashboard's saved time range) for as
 * long as the page is mounted. They apply only when the URL has no value.
 */
export function useGlobalScopeDefaults(defaults: GlobalScopeDefaults): void {
  const controller = useContext(GlobalScopeContext);
  const setPageDefaults = controller?.setPageDefaults;
  const from = defaults.timeRange?.from;
  const to = defaults.timeRange?.to;
  const refreshSeconds = defaults.refreshSeconds;
  useEffect(() => {
    if (!setPageDefaults) return;
    setPageDefaults({
      timeRange:
        from !== undefined && to !== undefined ? { from, to } : undefined,
      refreshSeconds,
    });
    return () => setPageDefaults(undefined);
  }, [setPageDefaults, from, to, refreshSeconds]);
}
