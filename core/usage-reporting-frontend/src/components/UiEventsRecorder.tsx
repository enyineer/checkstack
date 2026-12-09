import { useEffect, useMemo, useRef } from "react";
import { useLocation, useNavigationType } from "react-router";
import {
  consumeNavigationSource,
  markNavigationSource,
  matchRouteId,
  pluginRegistry,
  subscribeFindabilityEvents,
  usePluginClient,
  type AppRoute,
} from "@checkstack/frontend-api";
import {
  levelIncludes,
  UsageReportingApi,
} from "@checkstack/usage-reporting-common";
import { useSyncExternalStore } from "react";
import { useKeepaliveSender, useUsageReportingStatus } from "../hooks";
import { flushPending } from "../logic/keepalive";
import {
  resolveCountedRouteId,
  UI_FLUSH_INTERVAL_MS,
  UiEventBatcher,
} from "../logic/ui-events";

const subscribeRoutes = (onChange: () => void) =>
  pluginRegistry.subscribe(onChange);
const getRoutes = (): AppRoute[] => pluginRegistry.getAllRoutes();

/**
 * Page-view counters for opt-in usage reporting (usage level and up). Mounts
 * the active recorder only while the instance reports at that level for a
 * signed-in visitor; otherwise nothing subscribes and nothing is collected.
 */
export function UiEventsRecorder() {
  const { signedIn, data: status } = useUsageReportingStatus();
  if (
    !signedIn ||
    status === undefined ||
    !levelIncludes({ level: status.level, atLeast: "usage" })
  ) {
    return null;
  }
  return <ActiveUiEventsRecorder />;
}

function ActiveUiEventsRecorder() {
  const { pathname } = useLocation();
  const navigationType = useNavigationType();
  const routes = useSyncExternalStore(subscribeRoutes, getRoutes);
  const client = usePluginClient(UsageReportingApi);
  const record = client.recordUiEvents.useMutation();
  const batcherRef = useRef<UiEventBatcher | undefined>(undefined);
  if (batcherRef.current === undefined) batcherRef.current = new UiEventBatcher();
  const batcher = batcherRef.current;

  const routeId = useMemo(
    () =>
      resolveCountedRouteId({
        matchedRouteId: matchRouteId({ pathname, routes })?.routeId,
        pathname,
      }),
    [pathname, routes],
  );
  // Read at the arrival only; a change of it alone is not a navigation.
  const navigationTypeRef = useRef(navigationType);
  navigationTypeRef.current = navigationType;

  // A click on an in-app link marks "link"; the sidebar, breadcrumbs and
  // palette mark themselves after it (they run later), so the most specific
  // surface wins.
  useEffect(() => {
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (target instanceof Element && target.closest("a[href]") !== null) {
        markNavigationSource({ source: "link" });
      }
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, []);

  // Legacy redirects and not-found pages come from the shell's event bus.
  useEffect(
    () =>
      subscribeFindabilityEvents((event) => {
        if (event.type === "page.legacyRedirect") batcher.recordLegacyRedirect();
        if (event.type === "page.notFound") batcher.recordNotFound();
      }),
    [batcher],
  );

  useEffect(() => {
    // Only a counted page consumes the mark, so a redirect (which lands on a
    // route of its own right after) keeps its source.
    const counted = routeId !== undefined;
    const marked = counted ? consumeNavigationSource() : undefined;
    // Back / forward carry no click, so they are never attributed to a surface.
    const source =
      navigationTypeRef.current === "POP" && counted ? "other" : marked;
    batcher.recordNavigation({ routeId, pathname, source });
  }, [batcher, pathname, routeId]);

  // Batched sends: one call per minute at most. The last batch goes out as a
  // keepalive request when the page is hidden, hides for good (`pagehide`) or
  // the recorder unmounts, because a normal request is cancelled as the page
  // closes. Draining is destructive, so the events that fire together for one
  // closing page send the batch once. Best effort: a failed batch is dropped.
  const mutateRef = useRef(record.mutate);
  mutateRef.current = record.mutate;
  const sendKeepalive = useKeepaliveSender({ procedure: "recordUiEvents" });
  const sendKeepaliveRef = useRef(sendKeepalive);
  sendKeepaliveRef.current = sendKeepalive;
  useEffect(() => {
    const flush = () => {
      const batch = batcher.drain();
      if (batch === undefined) return;
      mutateRef.current(batch);
    };
    const flushOnExit = () =>
      flushPending({
        drain: () => batcher.drain(),
        send: (batch) => sendKeepaliveRef.current(batch),
      });
    const interval = setInterval(flush, UI_FLUSH_INTERVAL_MS);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushOnExit();
    };
    document.addEventListener("visibilitychange", onVisibility);
    globalThis.addEventListener("pagehide", flushOnExit);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisibility);
      globalThis.removeEventListener("pagehide", flushOnExit);
      flushOnExit();
    };
  }, [batcher]);

  return null;
}
