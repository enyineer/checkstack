import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useSearchParams } from "react-router";
import {
  ALL_ENVIRONMENTS,
  DEFAULT_TIME_RANGE,
  GlobalScopeContext,
  readScopeParams,
  writeScopeParams,
  type DefaultEnvironmentSource,
  type GlobalScope,
  type GlobalScopeController,
  type GlobalScopeDefaults,
  type ScopeUrlState,
} from "@checkstack/frontend-api";
import {
  DEFAULT_REFRESH_SECONDS,
  applyStickyScope,
  effectiveEnvironmentId,
  resolveDefaultEnvironment,
  useKnownEnvironments,
} from "@checkstack/frontend-api/host";
import {
  isRelativeTimeRange,
  resolveTimeRange,
  type TimeRange,
} from "@checkstack/common";
import { scopePauseStore } from "./pause-store";

function roundedNow(): Date {
  return new Date(Math.floor(Date.now() / 1000) * 1000);
}

/**
 * Provides `useGlobalScope()`: environment and time range in the URL
 * (`env`, `from`, `to`, `refresh`), sticky across navigation, with pause.
 * Must sit inside the router.
 */
export function GlobalScopeProvider({
  routeScope,
  pathname,
  children,
}: {
  /** Controls the current page uses (sticky values apply only to these). */
  routeScope: { environment: boolean; time: boolean };
  pathname: string;
  children: React.ReactNode;
}): React.ReactElement {
  const [params, setParams] = useSearchParams();
  const url = useMemo(() => readScopeParams({ params }), [params]);
  const [pageDefaults, setPageDefaults] = useState<
    GlobalScopeDefaults | undefined
  >();
  const [reportedDefaults, setReportedDefaults] = useState<
    Partial<Record<DefaultEnvironmentSource, string>>
  >({});
  const [explicitPauseAt, setExplicitPauseAt] = useState<Date | undefined>();

  const timeRange: TimeRange =
    url.timeRange ?? pageDefaults?.timeRange ?? DEFAULT_TIME_RANGE;
  const refreshSeconds =
    url.refreshSeconds ??
    pageDefaults?.refreshSeconds ??
    DEFAULT_REFRESH_SECONDS;
  // An environment that was deleted (or is hidden from the caller) would narrow
  // every page to nothing, and Home would say that all is well. So it counts as
  // not chosen, once the list is there to tell.
  const knownEnvironments = useKnownEnvironments();
  const existing = (id: string | undefined): string | undefined =>
    id === undefined ||
    id === ALL_ENVIRONMENTS ||
    knownEnvironments === undefined ||
    knownEnvironments.some((environment) => environment.id === id)
      ? id
      : undefined;
  const defaultEnvironmentId = resolveDefaultEnvironment({
    user: existing(reportedDefaults.user),
    organization: reportedDefaults.organization,
  });
  // A page without the switch keeps `env` out of its URL, but the sidebar's
  // counts still follow the environment the user chose.
  const [chosenEnvironment, setChosenEnvironment] = useState(url.environment);
  useEffect(() => {
    if (url.environment !== undefined) setChosenEnvironment(url.environment);
  }, [url.environment]);
  const environmentId = effectiveEnvironmentId({
    urlEnvironment: existing(url.environment ?? chosenEnvironment),
    defaultEnvironmentId,
  });

  // `now` is state so a refresh tick re-resolves relative ranges; whole
  // seconds keep query keys stable within a tick.
  const [now, setNow] = useState(roundedNow);
  const refresh = useCallback(() => setNow(roundedNow()), []);
  useEffect(() => {
    setNow(roundedNow());
  }, [timeRange.from, timeRange.to]);

  const relative = isRelativeTimeRange({ range: timeRange });
  const resolved = useMemo(() => {
    const range = resolveTimeRange({ range: timeRange, now });
    return { start: range.from, end: range.to };
  }, [timeRange, now]);
  const paused: { at: Date } | undefined = explicitPauseAt
    ? { at: explicitPauseAt }
    : relative
      ? undefined
      : { at: resolved.end };
  const isPaused = paused !== undefined;

  useEffect(() => {
    scopePauseStore.setPaused(isPaused);
  }, [isPaused]);
  useEffect(() => () => scopePauseStore.setPaused(false), []);

  useEffect(() => {
    if (isPaused || refreshSeconds <= 0) return;
    const handle = setInterval(refresh, refreshSeconds * 1000);
    return () => clearInterval(handle);
  }, [isPaused, refreshSeconds, refresh]);

  // Sticky scope: remember values the user chose (or arrived with), and carry
  // them onto pages whose URL lacks them.
  const stickyRef = useRef<ScopeUrlState>({});
  useEffect(() => {
    stickyRef.current = { ...stickyRef.current, ...url };
  }, [url]);
  // Read through refs so the effect below runs only on navigation.
  const routeScopeRef = useRef(routeScope);
  routeScopeRef.current = routeScope;
  const paramsRef = useRef(params);
  paramsRef.current = params;
  useEffect(() => {
    const next = applyStickyScope({
      params: paramsRef.current,
      sticky: stickyRef.current,
      scope: routeScopeRef.current,
    });
    if (next) setParams(next, { replace: true });
  }, [pathname, setParams]);

  const setEnvironment = useCallback(
    ({ environmentId: next }: { environmentId: string | undefined }) => {
      setParams(
        (prev) =>
          writeScopeParams({
            params: prev,
            patch: { environment: next ?? ALL_ENVIRONMENTS },
          }),
        { replace: true },
      );
    },
    [setParams],
  );
  const setTimeRange = useCallback(
    ({ range }: { range: TimeRange }) => {
      setExplicitPauseAt(undefined);
      setParams((prev) =>
        writeScopeParams({ params: prev, patch: { timeRange: range } }),
      );
    },
    [setParams],
  );
  const setRefresh = useCallback(
    ({ seconds }: { seconds: number }) => {
      setParams(
        (prev) =>
          writeScopeParams({ params: prev, patch: { refreshSeconds: seconds } }),
        { replace: true },
      );
    },
    [setParams],
  );
  const pause = useCallback(() => setExplicitPauseAt(new Date()), []);
  const resume = useCallback(() => {
    setExplicitPauseAt(undefined);
    if (!relative) {
      setTimeRange({ range: pageDefaults?.timeRange ?? DEFAULT_TIME_RANGE });
    }
    setNow(roundedNow());
  }, [relative, pageDefaults?.timeRange, setTimeRange]);

  const reportDefaultEnvironment = useCallback(
    ({
      source,
      environmentId: id,
    }: {
      source: DefaultEnvironmentSource;
      environmentId: string | undefined;
    }) => {
      setReportedDefaults((prev) =>
        prev[source] === id ? prev : { ...prev, [source]: id },
      );
    },
    [],
  );

  const pausedAtMs = paused?.at.getTime();
  const scope = useMemo<GlobalScope>(
    () => ({
      environmentId,
      defaultEnvironmentId,
      timeRange,
      resolved,
      refreshSeconds,
      now,
      paused: pausedAtMs === undefined ? undefined : { at: new Date(pausedAtMs) },
      explicit: {
        environment: url.environment !== undefined,
        timeRange: url.timeRange !== undefined,
        refresh: url.refreshSeconds !== undefined,
      },
      setEnvironment,
      setTimeRange,
      setRefresh,
      pause,
      resume,
      refresh,
    }),
    [
      environmentId,
      defaultEnvironmentId,
      timeRange,
      resolved,
      refreshSeconds,
      now,
      pausedAtMs,
      url.environment,
      url.timeRange,
      url.refreshSeconds,
      setEnvironment,
      setTimeRange,
      setRefresh,
      pause,
      resume,
      refresh,
    ],
  );

  const controller = useMemo<GlobalScopeController>(
    () => ({ scope, setPageDefaults, reportDefaultEnvironment }),
    [scope, reportDefaultEnvironment],
  );

  return (
    <GlobalScopeContext.Provider value={controller}>
      {children}
    </GlobalScopeContext.Provider>
  );
}
