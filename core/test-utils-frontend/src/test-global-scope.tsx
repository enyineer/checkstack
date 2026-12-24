import React from "react";
import {
  GlobalScopeContext,
  type GlobalScope,
  type GlobalScopeController,
} from "@checkstack/frontend-api";

const noop = () => {};

/** The moment a {@link TestGlobalScope} calls "now". */
const TEST_NOW = new Date("2026-12-16T12:00:00Z");

/**
 * The environment and time range of the top bar, for a page that reads them
 * with `useGlobalScope()`. Default: every environment, the last 24 hours before
 * a fixed moment. `scope` replaces single values.
 */
export function TestGlobalScope({
  scope,
  children,
}: {
  scope?: Partial<GlobalScope>;
  children: React.ReactNode;
}): React.ReactElement {
  const controller: GlobalScopeController = {
    scope: {
      environmentId: undefined,
      defaultEnvironmentId: undefined,
      timeRange: { from: "now-24h", to: "now" },
      resolved: { start: new Date(TEST_NOW.getTime() - 86_400_000), end: TEST_NOW },
      refreshSeconds: 0,
      now: TEST_NOW,
      paused: undefined,
      explicit: { environment: false, timeRange: false, refresh: false },
      setEnvironment: noop,
      setTimeRange: noop,
      setRefresh: noop,
      pause: noop,
      resume: noop,
      refresh: noop,
      ...scope,
    },
    setPageDefaults: noop,
    reportDefaultEnvironment: noop,
  };
  return (
    <GlobalScopeContext.Provider value={controller}>{children}</GlobalScopeContext.Provider>
  );
}
