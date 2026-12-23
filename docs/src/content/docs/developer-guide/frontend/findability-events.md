---
title: "Findability events"
description: "The frontend-api event bus that feeds opt-in findability telemetry: event types, how to emit them, and how the navigation plugin aggregates them."
---

Findability telemetry measures search-then-navigate, dead ends and time to reach a page. The shell, the command palette and the UI kit report the moments that matter through a small, generic event bus in `@checkstack/frontend-api`, so none of them imports the plugin that measures them. The navigation plugin subscribes only while an administrator has turned the telemetry on. For what is collected and stored, see [Findability telemetry](/checkstack/user-guide/reference/findability-telemetry/).

## The contract

```ts
// @checkstack/frontend-api
export type FindabilityEvent =
  | { type: "search.selected"; query: string; resultCount: number }
  | { type: "search.abandoned"; query: string; resultCount: number }
  | { type: "page.notFound" }
  | { type: "page.emptyState" }
  | { type: "page.legacyRedirect" }; // an old URL was redirected

export function emitFindabilityEvent(event: FindabilityEvent): void;
export function subscribeFindabilityEvents(
  listener: (event: FindabilityEvent) => void,
): () => void;
export function useFindabilityPageEvent(
  type: "page.notFound" | "page.emptyState" | "page.legacyRedirect",
): void;
```

- Emitting with no subscriber is a loop over an empty set, so emitters never check whether telemetry is on.
- A throwing subscriber never breaks the emitter.
- Events carry no user identity. The subscriber turns them into counters before anything leaves the browser.

## Who emits what

| Event | Emitted by |
|-------|-----------|
| `page.notFound` | `NotFound` in `@checkstack/ui` (the app's catch-all route and any page that renders it for a missing object). |
| `page.emptyState` | `EmptyState` in `@checkstack/ui`. It only counts as a dead end when the user leaves within 10 seconds. |
| `page.legacyRedirect` | The app shell and the settings pages, when an old address is redirected. |
| `search.selected` | The command palette (`command-frontend`), when a result is chosen. |
| `search.abandoned` | The command palette, when it closes without a choice after a query was typed. |

Navigation itself is not an event: the recorder reads it from the router.

## Emitting from your page

Pages that use `NotFound` or `EmptyState` from `@checkstack/ui` report automatically. A page with its own not-found view emits once on mount:

```tsx
import { useFindabilityPageEvent } from "@checkstack/frontend-api";

function MissingObject() {
  useFindabilityPageEvent("page.notFound");
  return <p>This object no longer exists.</p>;
}
```

A custom search surface can report the same way as the palette:

```ts
import { emitFindabilityEvent } from "@checkstack/frontend-api";

emitFindabilityEvent({ type: "search.abandoned", query, resultCount: 0 });
```

> [!IMPORTANT]
> Never put identifiers or personal data into an event. The `query` of a search event is normalized and kept only when the administrator opts in to search terms, but the event bus itself is a public in-browser API: treat everything you emit as visible to any subscriber.

## How the navigation plugin aggregates

`navigation-frontend` mounts a headless `FindabilityRecorder` in `ShellHeadlessSlot`. It reads `navigation.getFindabilityStatus` (cached for 5 minutes) and, only when collection is on, subscribes to the bus and watches the router:

- `FindabilityTracker` (`findability.logic.ts`, pure and unit-tested) classifies arrivals, quick backs, empty-state exits, not-founds, palette attribution (a navigation within 5 seconds of a choice) and time to reach a page from app start or from Home.
- Counters are summed in memory per (metric, route id, bucket) and sent with `navigation.recordFindability` about every 5 minutes and when the tab is hidden.
- The backend re-sanitizes every batch (search terms dropped unless kept, not-found patterns re-derived, timings clamped) and adds it to `findability_daily` with one atomic upsert per key, so any number of pods can ingest concurrently.

The admin procedures (`getFindabilitySettings`, `setFindabilitySettings`, `getFindabilityReport`, `clearFindabilityData`) require `navigation.findability.manage` and are deliberately not team-scoped: the data is instance-wide and belongs to no resource.
