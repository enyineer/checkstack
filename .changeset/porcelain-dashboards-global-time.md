---
"@checkstack/dashboards-common": minor
"@checkstack/dashboards-frontend": minor
---

Dashboards use the app shell's global time range.

- Inside the app, `useDashboardTime` is an adapter over `useGlobalScope()`: the top bar's time range and auto-refresh drive every panel, and a dashboard's saved settings register as page defaults. The dashboard page no longer renders its own time controls (Home and public dashboards still do); public dashboards keep a standalone URL clock.
- The dashboard view route declares `scope.time`, `kiosk` (`?kiosk` wall mode) and `recent` (starrable), and sets its title as the breadcrumb label instead of rendering its own breadcrumbs.

Upgrade notes (not a breaking change to any package API):
- the time-range grammar now lives in `@checkstack/common`; `dashboards-common`'s `time-range` module and the `TimeExpressionSchema` / `TimeRangeSchema` / `RefreshIntervalSchema` exports are deprecated re-exports of it.
