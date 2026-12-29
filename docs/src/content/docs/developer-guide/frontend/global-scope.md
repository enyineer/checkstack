---
title: "Global scope"
description: "useGlobalScope: the environment and time range every app page shares, kept in the URL, sticky across pages, with pause and page defaults."
---

The global scope is the environment and the time range that every app page shares. The top bar shows the controls (the environment picker and the time range with its auto-refresh, each on the pages that opt in), and pages read the values with `useGlobalScope()` from `@checkstack/frontend-api`. The values live in the URL, so any address is shareable. This page describes the API; [App shell](/checkstack/developer-guide/frontend/app-shell/) describes the chrome around it.

## Read the scope

```tsx
import { useGlobalScope } from "@checkstack/frontend-api";

export const ErrorRatePanel = () => {
  const scope = useGlobalScope();
  const client = usePluginClient(MyApi);
  const stats = client.getStats.useGatedQuery({
    environmentId: scope.environmentId, // undefined = all environments
    from: scope.resolved.start,
    to: scope.resolved.end,
  });
  // `stats` is a GatedRead: render it through QueryBoundary.
  // ...
};
```

`useGlobalScope()` throws outside the app shell. A component that also renders on public pages (a status page renderer, a public dashboard) uses `useGlobalScopeOptional()`, which returns `undefined` there.

The returned `GlobalScope`:

```ts
interface GlobalScope {
  /** Selected environment, undefined = all environments. */
  environmentId: string | undefined;
  /** The org / user default environment, when one is set. */
  defaultEnvironmentId: string | undefined;
  timeRange: TimeRange;
  /** `timeRange` resolved against `now`. */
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
```

Use `resolved.start` / `resolved.end` in query inputs rather than resolving `timeRange` yourself: the shell re-resolves them on every refresh tick, so a relative range such as `now-6h` slides forward and time-scoped queries refetch.

## Opt a route in

A route declares which controls it uses with `scope` on its registration. There is no control by default: a page that reads `environmentId` declares `environment: true`, and one that reads data over time declares `time: true`.

```tsx
createFrontendPlugin({
  metadata: pluginMetadata,
  routes: [
    {
      route: myRoutes.routes.overview,
      load: () => import("./pages/Overview").then((m) => ({ default: m.Overview })),
      gate: { procedure: MyApi.contract.getStats },
      scope: { environment: true, time: true },
    },
  ],
});
```

> [!IMPORTANT]
> Declare `environment: true` exactly when the page reads the environment, itself or through a component or slot filler it renders. `scripts/environment-scope-routes.test.ts` follows the imports and slots of every page and fails in both directions: on a switch that changes nothing, and on a page that filters by an environment nobody can see.

Settings pages never show the time range, whatever the route declares. Home, `/monitors` and `/explore` use the environment picker only. In-tree, the page Logs, metrics and traces, the stream pages and the dashboards pages opt in to the time range.

## URL parameters

The scope owns four query parameters (`SCOPE_PARAMS`):

| Param | Value |
| --- | --- |
| `env` | An environment id, or `all` (`ALL_ENVIRONMENTS`) for an explicit "All environments" |
| `from`, `to` | Time expressions from `@checkstack/common` (`now-6h`, `now`, ISO dates). Both must be valid, or both are ignored |
| `refresh` | Auto-refresh interval in seconds |

```text
/signals/logs?env=3f2c...&from=now-6h&to=now&refresh=30
```

Invalid values are ignored as if absent. The pure helpers `readScopeParams` and `writeScopeParams` parse and patch these params; use them in tests or when you build a link that must carry a scope.

## Defaults and stickiness

- **Time range.** Without `from` / `to` in the URL the range is `DEFAULT_TIME_RANGE` (`now-24h` to `now`) and relative ranges refresh every `DEFAULT_REFRESH_SECONDS` (30) seconds, unless the page registered its own defaults.
- **Environment.** Without `env` in the URL the page uses the default environment: the user's own (stored by the navigation plugin) or else the organization's (`isDefault` on an environment, owned by the catalog). `env=all` overrides both. An environment that no longer exists, or that the user may not see, counts as not chosen once the catalog has reported its list with `useReportEnvironmentDirectory`: narrowing to it would hide every problem.
- **Sticky values.** A value the user chose (or arrived with in the URL) carries onto the next page that uses that control and whose URL has none. Links therefore never need to carry the scope. Only routes that declare a control get the sticky value written into their URL. On other pages `environmentId` stays the chosen environment, so the counts in the sidebar do not change on the way.
- **Pause.** The freshness marker in the top bar pauses and resumes. An absolute range (two fixed dates) is always paused. While paused the refresh tick stops and signal-driven query invalidations are buffered until the user resumes.

## Page defaults

A page that has its own saved range, such as a dashboard, registers it with `useGlobalScopeDefaults`. The defaults apply only while the URL has no value and are removed when the page unmounts:

```tsx
import { useGlobalScopeDefaults } from "@checkstack/frontend-api";

useGlobalScopeDefaults({
  timeRange: dashboard?.timeRange, // e.g. { from: "now-7d", to: "now" }
  refreshSeconds: dashboard?.refreshSeconds,
});
```

## Reporting a default environment

The shell imports no domain plugin, so the plugins that know a default report it with `useReportDefaultEnvironment` while mounted. The user's own default (`source: "user"`) wins over the organization's (`source: "organization"`); `resolveDefaultEnvironment` implements that rule.

```tsx
import { useReportDefaultEnvironment } from "@checkstack/frontend-api";

// navigation-frontend: the user's saved preference
useReportDefaultEnvironment({ source: "user", environmentId: preference?.environmentId });
// catalog-frontend: the environment flagged isDefault
useReportDefaultEnvironment({ source: "organization", environmentId: organizationDefault });
```

Mount a reporter through `ShellHeadlessSlot`, not inside a top-bar control. The slot also renders in kiosk and wall mode, where the top bar (and so the environment picker) does not, and a default reported only from a control would be ignored there. catalog-frontend reports the organization default from `OrganizationDefaultEnvironmentReporter` and navigation-frontend reports the user's own from `UserDefaultEnvironmentReporter`.

## Rules

- Read the environment and time range from `useGlobalScope()`; do not add page-local `?env=` or `?from=` parameters or a second picker.
- Pass `environmentId` through as `undefined` for "all environments"; do not substitute the default yourself, the scope already did.
- Key queries on `resolved.start` / `resolved.end` (or on `now`) so the refresh tick refetches them, and do not start your own polling interval for the same data.
- In per-row components, read the scope once in the parent and pass the values down; see [Performance](/checkstack/developer-guide/frontend/performance/).
