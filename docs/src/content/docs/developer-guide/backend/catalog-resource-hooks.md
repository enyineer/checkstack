---
title: "Catalog, dependency, dashboard and embed hooks"
description: The core.resource announcements the catalog, dependency, dashboards and embed plugins emit, and the dependency.impact.propagated hook.
---

Plugins that own team-scopable resources announce every create, update and delete with `emitResourceLifecycle` from `@checkstack/backend-api`. It emits `core.resource.created`, `core.resource.updated` or `core.resource.deleted` with the payload `{ resourceType, ids, changedFields? }`. The payload carries ids only, never record data: listeners re-read the record through the owner's API with their own access.

```ts
import { emitResourceLifecycle } from "@checkstack/backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";

await db.transaction(async (tx) => {
  await addToGroup({ tx, systemId, groupId });
  await emitResourceLifecycle({
    emitHook,
    tx, // the event commits or rolls back with the write
    event: "updated",
    resourceType: catalogResourceTypes.system,
    ids: [systemId],
    changedFields: ["groups"],
  });
});
```

Every announcement of these plugins is recorded in the same database transaction as the write (`tx`), so it commits or rolls back with it: a failed write announces nothing, a crash cannot lose it, and nothing is announced when nothing changed (a delete of an unknown id announces nothing). Side effects outside the database (notifications, cache invalidation, realtime signals) run after the commit.

## Catalog

The catalog routes every write through one service (`createCatalogWriteService`), shared by the RPC router, the GitOps kinds and the automation action, so the paths cannot drift.

| Resource type | Event | When | `changedFields` |
| --- | --- | --- | --- |
| `catalog.system` | `created` | A system was created. | |
| `catalog.system` | `updated` | A field changed, a system joined or left a group, or its environments changed. | the fields set (`name`, `description`, `metadata`), `groups`, or `environments` |
| `catalog.system` | `deleted` | A system was deleted. | |
| `catalog.group` | `created`, `updated`, `deleted` | A group was created, edited, reordered (`sortOrder`) or deleted. | the fields set, or `sortOrder` |
| `catalog.environment` | `created`, `updated`, `deleted` | An environment was created, edited, made or unmade the default (`isDefault`, every environment whose flag flipped), or deleted. | the fields set, or `isDefault` |

The `catalog.system.update_metadata` automation action announces `updated` with `changedFields: ["metadata"]`.

## Dependencies

`dependency.dependency` is announced from the dependency lifecycle (RPC, the GitOps `System.dependencies` extension and the create and remove automation actions). Deleting a catalog system also removes the edges that touch it; those edge ids are announced as `deleted` too. An update lists the fields the caller set (`impactType`, `transitive`, `label`, `healthCheckRules`).

The hook `dependency.impact.propagated` is declared in `@checkstack/dependency-common` as `dependencyHooks.impactPropagated`. It fires once per upstream health change that moved at least one downstream derived state.

```ts
import { dependencyHooks } from "@checkstack/dependency-common";

onHook({
  hook: dependencyHooks.impactPropagated,
  listener: async ({ sourceSystemId, affectedSystems }) => {
    // affectedSystems: { systemId, previousState, newState }[]
  },
  options: { mode: "work-queue", workerGroup: "my-impact", staleAfterSeconds: OUTWARD_STALE_AFTER_SECONDS },
});
```

The automation trigger `dependency.impact_propagated` is sourced from this hook.

## Dashboards

`dashboards.dashboard` is announced by `createDashboard`, `updateDashboard` (with the fields set) and `deleteDashboard`, which the AI propose tool also uses. Dashboards removed with their deleted system are announced as `deleted`, and dashboards rewritten to a replacement role at boot are announced as `updated` with `["visibleRoleIds"]`.

## Embed widgets

`embed.widget` is a code-registered definition, so its lifecycle is registration. `created` is announced when a plugin registers a widget (at every boot, once the hook emitter exists), `deleted` when the contributing plugin is uninstalled, and `updated` when an admin changes the per-surface toggles (`changedFields` names the surfaces, `ids` the widgets switched on or off).

## Test a subscriber

`createTestPlugin` hands an event to the listeners your plugin subscribed with `onHook`:

```ts
import { coreHooks } from "@checkstack/backend-api";
import { catalogResourceTypes } from "@checkstack/catalog-common";
import { createTestPlugin } from "@checkstack/test-utils-backend";

const t = createTestPlugin({ plugin });
await t.boot();
await t.fireHook({
  hook: coreHooks.resourceDeleted,
  payload: { resourceType: catalogResourceTypes.system, ids: ["system-1"] },
});
// Now assert that your rows for "system-1" are gone.
```

Fire the same event twice: delivery is at least once, so the second run must change nothing. See [Backend utilities](/checkstack/developer-guide/testing/backend-utilities/).
