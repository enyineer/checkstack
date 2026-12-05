# @checkstack/cache-utils

## 0.3.4

### Patch Changes

- @checkstack/cache-api@0.3.23

## 0.3.3

### Patch Changes

- @checkstack/cache-api@0.3.22

## 0.3.2

### Patch Changes

- @checkstack/cache-api@0.3.21

## 0.3.1

### Patch Changes

- @checkstack/cache-api@0.3.20

## 0.3.0

### Minor Changes

- bd41130: feat(cache-utils): add `CachedScope.wrapManyBatched` (epoch-guarded batched read-through)

  `wrapManyBatched(ids, { keyFor, load })` serves cache hits and loads the MISSES
  in ONE batched call (unlike `wrapMany`, which runs a loader per id), returning
  values in input order. Crucially it carries the SAME per-key epoch guard as
  `wrap`: a value is only written back if its key was not invalidated during the
  load, so a concurrent mutation that invalidates a key mid-load truly wins the
  race and cannot be clobbered by an in-flight loader's stale write. It also fails
  open (a `provider.get` error is treated as a miss). This is the primitive the
  auth `role -> access-rule ids` cache uses to keep its batched miss-load without
  giving up the staleness guarantee the single-key `wrap` path already had.

## 0.2.24

### Patch Changes

- @checkstack/cache-api@0.3.19

## 0.2.23

### Patch Changes

- @checkstack/cache-api@0.3.18

## 0.2.22

### Patch Changes

- @checkstack/cache-api@0.3.17

## 0.2.21

### Patch Changes

- @checkstack/cache-api@0.3.16

## 0.2.20

### Patch Changes

- @checkstack/cache-api@0.3.15

## 0.2.19

### Patch Changes

- @checkstack/cache-api@0.3.14

## 0.2.18

### Patch Changes

- @checkstack/cache-api@0.3.13

## 0.2.17

### Patch Changes

- @checkstack/cache-api@0.3.12

## 0.2.16

### Patch Changes

- @checkstack/cache-api@0.3.11

## 0.2.15

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/cache-api@0.3.10

## 0.2.14

### Patch Changes

- @checkstack/cache-api@0.3.9

## 0.2.13

### Patch Changes

- @checkstack/cache-api@0.3.8

## 0.2.12

### Patch Changes

- @checkstack/cache-api@0.3.7

## 0.2.11

### Patch Changes

- @checkstack/cache-api@0.3.6

## 0.2.10

### Patch Changes

- @checkstack/cache-api@0.3.5

## 0.2.9

### Patch Changes

- @checkstack/cache-api@0.3.4

## 0.2.8

### Patch Changes

- @checkstack/cache-api@0.3.3

## 0.2.7

### Patch Changes

- @checkstack/cache-api@0.3.2

## 0.2.6

### Patch Changes

- @checkstack/cache-api@0.3.1

## 0.2.5

### Patch Changes

- Updated dependencies [aa89bc5]
  - @checkstack/cache-api@0.3.0

## 0.2.4

### Patch Changes

- @checkstack/cache-api@0.2.4

## 0.2.3

### Patch Changes

- @checkstack/cache-api@0.2.3

## 0.2.2

### Patch Changes

- @checkstack/cache-api@0.2.2

## 0.2.1

### Patch Changes

- @checkstack/cache-api@0.2.1

## 0.2.0

### Minor Changes

- 8d1ef12: ## Per-entity caching with single-flight + safe invalidation across the dashboard hot paths

  ### `@checkstack/cache-api`

  - **Breaking** for backend implementors: `CacheProvider` now requires `deleteByPrefix(prefix: string): Promise<number>` for family-level invalidation. The in-memory provider implements it; downstream providers (Redis, etc.) must add it before upgrading.
  - `createScopedCache` forwards `deleteByPrefix` and keeps prefixes scoped to the calling plugin.

  ### `@checkstack/cache-utils` (new package)

  High-level read-through caching helpers built on `CacheProvider`:

  - `createCachedScope({ cacheManager, pluginId })` returns a scope with `wrap`, `wrapMany`, `invalidate`, and `invalidatePrefix`.
  - **Single-flight**: concurrent cache misses for the same key share one loader.
  - **Per-entity bulk caching** via `wrapMany` so list/bulk RPCs cache by id rather than by the full input shape — overlapping callers share entries and invalidation stays exact.
  - **Race-safe invalidation** via per-key epoch counters: a loader started before a mutation cannot repopulate the cache with stale data after the mutation invalidates it. The mutation invariant is `db.write → cache.invalidate (await) → signals.emit`.
  - Cache failures fall through to the loader so a cache outage cannot break reads.

  ### `@checkstack/backend`

  - The internal null `CacheProvider` (used when no cache backend is configured) now implements the new `deleteByPrefix` method as a no-op. Patch bump only — no behavior change for existing callers.

  ### `@checkstack/healthcheck-backend`

  - `getSystemHealthStatus` and `getBulkSystemHealthStatus` now read through a per-system cache (`healthcheck:status:<systemId>`), eliminating N database queries per dashboard refresh for unchanged systems.
  - Mutation paths (configuration CRUD, system associations, satellite ingest, queue-driven check runs, system/satellite removal hooks) invalidate affected keys before broadcasting their signals so frontend refetches always observe fresh data.

  ### `@checkstack/incident-backend`

  - `listIncidents`, `getIncident`, `getIncidentsForSystem`, and `getBulkIncidentsForSystems` now read through a scoped cache:
    - per-incident at `incident:<id>`
    - per-system at `system:<systemId>`
    - per-filter-shape at `list:<stable-stringify(filters)>` for the few list shapes the dashboard polls
  - Mutations (`createIncident`, `updateIncident`, `addUpdate`, `resolveIncident`, `deleteIncident`) invalidate the incident, every affected system, and every cached list before broadcasting `INCIDENT_UPDATED`.
  - The catalog `systemDeleted` cleanup hook drops that system's cached entries.

  ### `@checkstack/maintenance-backend`

  - `listMaintenances`, `getMaintenance`, `getMaintenancesForSystem`, and `getBulkMaintenancesForSystems` use the same per-entity / per-system / per-filter-shape pattern as incidents.
  - Mutations (`createMaintenance`, `updateMaintenance`, `addUpdate`, `closeMaintenance`, `deleteMaintenance`) invalidate before broadcasting `MAINTENANCE_UPDATED`.

  ### `@checkstack/catalog-backend`

  - Topology reads (`getEntities`, `getSystems`, `getSystem`, `getGroups`, `getSystemGroupIds`) cache under the `entity:` family (25s TTL).
  - Views (`getViews`) and per-system contacts (`getSystemContacts`) cache in their own families.
  - System / group / membership mutations drop the entire `entity:` family (every reader joins the same tables); view and contact mutations drop only their respective scopes.

  ### `@checkstack/slo-backend`

  - `listObjectives`, `getObjective`, `getObjectivesForSystem`, and `getBulkObjectivesForSystems` cache results including the expensive `engine.computeStatus` output.
  - Per-entity caching for the bulk handler so dashboards with overlapping system sets share entries.
  - Mutations (`createObjective`, `updateObjective`, `deleteObjective`) invalidate before broadcasting `SLO_STATUS_CHANGED`.

  ### `@checkstack/anomaly-backend`

  - New `router-cache.ts` adds a cache scope distinct from the existing detector baseline cache, keyed by stable filter hash.
  - `getAnomalies` and `getAnomalyBaselines` cache through this scope (15s TTL).
  - The detector invalidates the router cache before broadcasting `ANOMALY_STATE_CHANGED` on every state transition (suspicious/anomaly/recovered).
  - Config mutations also invalidate.

  ### `@checkstack/notification-backend`

  - `getUnreadCount`, `getNotifications`, and `getSubscriptions` cache per-user.
  - `markAsRead`, `deleteNotification`, `notifyUsers`, and `notifyGroups` invalidate every affected user's cache before sending realtime signals to that user.
  - `subscribe` and `unsubscribe` invalidate the user's subscription cache.

  ### `@checkstack/announcement-backend`

  - `getActiveAnnouncements` caches per-user (or anonymous) and per-`includeDismissed` flag (45s TTL — admin-driven, slowly changing).
  - `listAllAnnouncements` caches under a single key.
  - `dismissAnnouncement` only drops that user's cache; `createAnnouncement`, `updateAnnouncement`, `deleteAnnouncement` drop every user's cache before broadcasting `ANNOUNCEMENT_UPDATED`.
  - The auth `userDeleted` cleanup hook drops that user's cached entries.

### Patch Changes

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/cache-api@0.2.0
