---
title: "Findability telemetry"
description: "What the opt-in findability telemetry collects, what it never collects, where it is stored, how long it is kept and how to turn it off."
---

Findability telemetry tells an administrator whether people find their way around Checkstack: which pages are dead ends, which pages take long to reach and which searches lead nowhere. It is off by default, it stores aggregate counters only, and nothing ever leaves your instance.

## Turn it on or off

Open **Settings > Platform > Findability** (`/settings/findability`). You need the `navigation.findability.manage` access rule; administrators hold it, and no other role gets it by default.

- **Collect findability telemetry** turns collection on or off. While it is off, browsers do not record anything and send nothing, and the server drops any batch it still receives.
- **Keep normalized search terms** (off by default) stores a normalized form of command palette searches with the search counters. See [Search terms](#search-terms).
- **Retention** sets how many days of counters are kept (7 to 365, default 90).
- **Delete collected data** removes every stored counter at once. The settings stay as they are.

An agent can do the same with `navigation.getFindabilitySettings`, `navigation.setFindabilitySettings`, `navigation.getFindabilityReport` and `navigation.clearFindabilityData`, with the same access rule.

```json
{ "enabled": true, "recordSearchTerms": false, "retentionDays": 90 }
```

## What is collected

Only counters, summed per UTC day, per page and per metric. A page is identified by its route id (for example `catalog.home`, the Systems list), never by its URL.

| Metric | Counted when |
|--------|--------------|
| Page views | Someone arrives at a page. |
| Searches that navigated | A command palette result is chosen and the app opens a page within 5 seconds. Counted against the page it led to. |
| Searches abandoned | The palette closes without a choice although it showed results. Counted against the page the search started on. |
| Searches without results | The palette closes on a query that had no results. |
| Not found | "Route not found", or a page's own not-found state, is shown. When no page matched at all, only a coarse path pattern is kept: the first path segment, for example `/incidents/*`. |
| Quick back | Someone goes back within 10 seconds of arriving on a page. |
| Empty state exits | A page showed an empty state and the person left it within 10 seconds. |
| Time to reach from Home | The time from the last visit to Home to the first arrival at a page, summed with a sample count. |
| Time to reach from app start | The time from opening the app to the first arrival at a page, summed with a sample count. The page the app was opened on is not counted. |

Times above 30 minutes are dropped. The browser sums counters in memory and sends them in one batch about every 5 minutes, and when the tab is hidden or closed.

## What is never collected

- No user id, email, name, role, team or session id. Counters from all users are added together.
- No IP address, user agent, screen size or device data is stored.
- No raw URL, query string, path parameter or resource id. A page is a route id.
- No individual event or timestamp: only per-day sums.
- No raw search text. Search terms are stored only in normalized form, and only when you turn that on.
- Nothing is sent outside your instance. There is no third-party analytics service.

## Search terms

With **Keep normalized search terms** off, search counters are kept per page with no term. With it on, the term is normalized in the browser and again on the server before it is stored:

- lowercased, with whitespace collapsed,
- every run of digits replaced by `#`, and id-like tokens (UUIDs, long hex) replaced by `#` as a whole,
- cut to 48 characters.

So `INC-1234` is stored as `inc-#` and `10.0.0.12` as `#.#.#.#`. A search can still contain a word someone typed, such as a system or customer name, so only turn this on when that is acceptable for your instance.

## Where it is stored and for how long

Counters live in your Checkstack database, in the `findability_daily` table of the navigation plugin; the settings live in the platform's plugin configuration. An hourly job deletes days older than the retention window, and shortening the retention deletes the older days at once.

## The report

The same settings page shows, for the last 7, 30 or 90 days (never more than the retention):

- totals of page views, searches and dead ends,
- the top dead ends, with page views alongside so you can compare,
- the slowest pages to reach, from Home and from app start,
- where palette searches led,
- searches that led nowhere, per normalized term when terms are kept.

> [!TIP]
> A page with many quick backs or empty state exits is often a page people open by mistake from the sidebar or search. Compare its label with what people searched for before they gave up.

For developers who want their page to report not-found or empty states, see [Findability events](/checkstack/developer-guide/frontend/findability-events/).
