---
title: "Queue and cache settings"
description: "How the Settings > Platform > Queue and cache page is built: the queue plugin owns the page and the cache plugin contributes its section."
---

Queue and cache configuration lives on one settings page, Settings > Platform > Queue and cache (`/settings/queue-and-cache`). The queue plugin owns the page; the cache plugin contributes the Cache section through the settings descriptor mechanism. The former `core/infrastructure-frontend` and `core/infrastructure-common` packages and their `InfrastructureTabsSlot` were removed; old `/infrastructure/config?tab=*` links redirect to the matching section.

## Architecture

```text
core/queue-common    -> queueAndCacheSettingsPage, queueRoutes, queueLegacyRedirects
core/queue-frontend  -> QueueAndCachePage (Queue section + contributed sections)
core/cache-common    -> cacheSettingsSection (contributed to page "queue-and-cache")
core/cache-frontend  -> CacheSettingsSection (the lazy section body)
```

The page owner never imports the contributor: the cache plugin addresses the page by its id string, so the dependency direction stays from the specific plugin to the page owner's contract.

## Sections and access

Each section declares its own gate in the descriptor, so a user who can only read the cache still sees the page with just the Cache section. Inside a section, configuration forms take a `canUpdate` flag derived from the plugin's `manage` rule.

```ts
export const cacheSettingsSection = defineSettingsSection({
  pageId: "queue-and-cache",
  pluginId: pluginMetadata.pluginId,
  section: {
    id: "cache",
    label: "Cache",
    gate: { anyRule: [cacheAccess.settings.manage] },
    aiTools: ["cache.getConfiguration", "cache.updateConfiguration"],
  },
});
```

A section body stacks a Runtime part on top (read-only live state, typically a polled query) and a Configuration part below that respects `canUpdate`. See [Settings descriptors](/checkstack/developer-guide/frontend/settings/) for how pages and contributed sections are registered.

## Surfacing runtime state

Both Queue and Cache expose a runtime endpoint:

- **Queue** - `getStats` returns `{ pending, delayed, processing, completed, failed, scope }`.
  `listJobs({ state, offset, limit })` returns
  `{ items: JobSummary[], total, hasMore }` for the Active / Recent failed /
  Recent completed tables. Pagination is offset-based; `total` is `null`
  when the backend can't compute it cheaply, and the UI uses `hasMore` to
  drive the next button. Payloads are deliberately omitted - they may
  carry secrets, so showing them needs a separate manage-access gate.
- **Cache** - `getRuntimeStats` returns the active provider id plus
  `{ keyCount, sizeBytes, hits, misses, scope }`. Each numeric field is
  nullable; backends that can't report a metric cheaply (e.g. remote caches
  without a cheap stats command) return `null`. The UI renders `null` as `—`.
  `listEntries({ offset, limit, sortBy: "biggest" | "newest" })` returns
  `{ supported, items: CacheEntrySummary[], total, hasMore }`
  (key, byteSize, expiresAt - no values). Backends without affordable
  enumeration return `supported: false`.

### Aggregation across multiple queues

`QueueManager.listJobs` is offset-paginated across the queue set: it
over-fetches `[0, offset+limit)` from each underlying queue, merge-sorts,
then slices the requested window. This keeps the common single-queue case
free of overhead while keeping multi-queue deployments correctly ordered.
Deeply paginated requests (large `offset`) are wasteful by design - the UI
caps `limit` at 200 per request and most users never page beyond the first
few pages.

Cache backends opt in by declaring `capabilities.stats` and
`capabilities.listEntries` and implementing the matching `getStats?` and
`listEntries?` methods on `CacheProvider`. The router answers from the
DECLARATION (`supported: false` when `listEntries` is not declared), never from
a method happening to exist. The in-memory backend is the reference impl.
`Queue<T>.listJobs` is **required**: every queue plugin must implement it.

## Backend capabilities and the warnings

The Queue and Cache tabs never recognize a backend by its id. `getPlugins`
serves each backend's shared registry metadata (`label`, `description`, `icon`)
with its declared `capabilities` and `isDefault`, and the tab decides what to
show from them:

- A backend with `capabilities.distributed === false` gets the "single instance"
  warning (`queueBackendWarning` and `cacheBackendWarning`); a persistent
  single-instance queue says its jobs survive a restart.
- `getConfiguration` returns `status: "unavailable"` with `unavailableReason`
  when the active backend's plugin was uninstalled; the tab shows it as an error
  and the user can install the plugin again or save another backend.
- Each tab has a connection test (`queue.testConnection`,
  `cache.testConnection`) that checks the draft with the shared
  `ConnectionTestPanel` before it is saved.

```ts
const warning = queueBackendWarning({ capabilities: selectedPlugin?.capabilities });
```

## Horizontal scaling: scope flag

Both `QueueStats` and `CacheStats` carry a `scope: "instance" | "cluster"`
field. In-memory backends report `"instance"` (their state lives in the
local process); Redis-backed queues/caches report `"cluster"` (state is
shared across replicas).

When `scope === "instance"`, the runtime panel shows an
`<InstanceScopeBanner scope={stats?.scope} subject="queue">` above the numbers.
It says that they come from one server and that Redis lets all servers share
one queue. It shows nothing while `scope` is not known yet.

`QueueManager.getAggregatedStats` reduces conservatively: any queue
reporting `"instance"` causes the aggregate to also report `"instance"`,
since cluster-wide accuracy can't be claimed if any underlying queue is
local-only.
