import { useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigationType } from "react-router";
import {
  matchRouteId,
  readyData,
  subscribeFindabilityEvents,
  usePluginClient,
} from "@checkstack/frontend-api";
import { NavigationApi } from "@checkstack/navigation-common";
import { useRoutes, useSignedIn } from "../hooks";
import {
  FindabilityTracker,
  findabilityRouteId,
} from "../findability.logic";

/**
 * How often buffered counters are sent (also on tab hide and unmount). Kept
 * long on purpose: each send is one small request, and a mutation success
 * refreshes the navigation plugin's queries.
 */
const FLUSH_INTERVAL_MS = 5 * 60_000;

/** The status is re-read at most this often (admins rarely flip it). */
const STATUS_STALE_MS = 5 * 60_000;

/**
 * Findability telemetry (admin opt-in). Reads whether collection is on and,
 * only then, mounts the active recorder. While it is off nothing subscribes
 * to findability events and nothing is sent.
 */
export function FindabilityRecorder() {
  const signedIn = useSignedIn();
  const client = usePluginClient(NavigationApi);
  const status = client.getFindabilityStatus.useGatedQuery(undefined, {
    enabled: signedIn,
    staleTime: STATUS_STALE_MS,
  });
  // Recording is opt-in: anything but a ready "on" records nothing.
  const current = readyData(status);
  if (!signedIn || current?.enabled !== true) return null;
  return (
    <ActiveFindabilityRecorder
      // Remount (fresh tracker) when the admin changes the term setting.
      key={String(current.recordSearchTerms)}
      recordSearchTerms={current.recordSearchTerms}
    />
  );
}

function ActiveFindabilityRecorder({
  recordSearchTerms,
}: {
  recordSearchTerms: boolean;
}) {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  const routes = useRoutes();
  const client = usePluginClient(NavigationApi);
  const trackerRef = useRef<FindabilityTracker | undefined>(undefined);
  if (trackerRef.current === undefined) {
    trackerRef.current = new FindabilityTracker({
      startedAt: Date.now(),
      recordSearchTerms,
    });
  }
  const tracker = trackerRef.current;

  // Page and palette events from the shell, the palette and the UI kit.
  useEffect(
    () =>
      subscribeFindabilityEvents((event) =>
        tracker.onEvent({
          event,
          pathname: globalThis.location.pathname,
          at: Date.now(),
        }),
      ),
    [tracker],
  );

  // Navigations. Route ids only: params, ids and query strings stay here.
  const routeId = useMemo(
    () =>
      findabilityRouteId({
        matchedRouteId: matchRouteId({ pathname, routes })?.routeId,
        pathname,
      }),
    [pathname, routes],
  );
  // Read for the arrival only; a change of it alone is not a navigation.
  const navigationTypeRef = useRef(navigationType);
  navigationTypeRef.current = navigationType;
  useEffect(() => {
    tracker.onNavigate({
      routeId,
      pathname,
      isBack: navigationTypeRef.current === "POP",
      at: Date.now(),
    });
  }, [tracker, pathname, routeId]);

  // Batched sends: one call per interval at most, plus on tab hide / unmount.
  // Telemetry is best effort: a failed batch is dropped, never retried.
  const record = client.recordFindability.useMutation();
  const mutateRef = useRef(record.mutate);
  mutateRef.current = record.mutate;
  useEffect(() => {
    const flush = () => {
      const counters = tracker.drain();
      if (counters.length === 0) return;
      mutateRef.current({ counters });
    };
    const interval = setInterval(flush, FLUSH_INTERVAL_MS);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      flush();
    };
  }, [tracker]);

  return null;
}
