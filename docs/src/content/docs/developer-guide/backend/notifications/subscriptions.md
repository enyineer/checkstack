---
title: "Notification Subscriptions"
description: "Cross-plugin subscription pattern. The notification platform owns every groupId convention, lifecycle, and dispatch resolution; plugins declare what they emit and for which kind of resource, then c…"
---

Cross-plugin subscription pattern. The notification platform owns every
groupId convention, lifecycle, and dispatch resolution; plugins
declare *what* they emit and *for which kind of resource*, then call a
single dispatch RPC.

## The model

Three first-class objects:

1. **Notification target** - a typed handle on a *kind of resource*
   (catalog system, catalog group, future SLO objective, …). Owned by
   exactly one plugin (the resource's source of truth) and exported
   from that plugin's common package.

2. **Subscription spec** - a description of one *kind of subscription*
   a plugin offers for the resources of a given target. Carries
   display metadata; the groupId convention is derived
   (`<spec.ownerPlugin>.<spec.localId>.<resourceKey>`).

3. **Resource record** - pushed by the target's owner whenever a
   resource appears, is renamed, or disappears. notification-backend
   persists these and uses them to materialize one notification group
   per (registered spec × known resource) automatically.

Plus a fourth, optional object:

4. **Resource parent edges** - declared by the target's owner via
   `setNotificationResourceParents`. The dispatcher reads them at
   notification time to compute inherited group ids without callbacks
   to the owner.

## Author a target type

```ts
// catalog-common
export const catalogSystemTarget = defineNotificationTarget<{
  systemId: string;
  systemName: string;
}>({
  pluginMetadata,                        // namespacing
  localId: "system",                     // → targetTypeId: "catalog.system"
  resourceKind: "system",
  keyOf: ({ systemId }) => systemId,
  labelOf: ({ systemName }) => systemName,
  parents: { targetTypeId: "catalog.group" },        // optional
  legacy: { legacyGroupIdTemplate: "catalog.system.{resourceKey}" },
});
```

The target owner is responsible for keeping the resource registry in
sync:

```ts
// on resource creation/rename:
await notificationClient.upsertNotificationResource({
  targetTypeId: catalogSystemTarget.targetTypeId,
  resource: { resourceKey: system.id, displayLabel: system.name },
});

// on parent membership changes:
await notificationClient.setNotificationResourceParents({
  childTargetTypeId: catalogSystemTarget.targetTypeId,
  childResourceKey: systemId,
  parents: parentGroupIds.map(groupId => ({
    parentTargetTypeId: catalogGroupTarget.targetTypeId,
    parentResourceKey: groupId,
  })),
});

// on resource deletion:
await notificationClient.removeNotificationResource({
  targetTypeId: catalogSystemTarget.targetTypeId,
  resourceKey: systemId,
});
```

Catalog does this from `createSystem` / `updateSystem` / `deleteSystem`
/ `addSystemToGroup` / `removeSystemFromGroup`, and from a startup
`bootstrapNotificationTargets` that re-pushes everything for crash
recovery.

## Author a subscription spec

Pure data, no React, no lifecycle code:

```ts
// anomaly-common
const { defineSubscription } = createSubscriptionFactory(pluginMetadata);

export const anomalySystemSubscription = defineSubscription({
  localId: "system",
  target: catalogSystemTarget,
  display: {
    title: "Anomaly detection",
    description: "Spike and drift alerts for this system's metrics.",
    iconName: "Activity",
  },
});
```

### Declare the spec in `init`

Declare each spec once, from `init`, on the notification extension point:

```ts
import { notificationSubscriptionExtensionPoint } from "@checkstack/notification-backend";

init: async () => {
  const specs = env.getExtensionPoint(notificationSubscriptionExtensionPoint);
  specs.register(anomalySystemSubscription);
  specs.register(anomalyGroupSubscription);
},
```

The handle is bound to your plugin, and a spec whose `ownerPlugin` is another
plugin is rejected. There is no second registration over RPC and nothing to
declare at register time.

notification-backend collects every contributed spec and persists them after
all plugins finished `afterPluginsReady` (the `pluginsReady` hook), so the
target types the specs point at (registered by their owning plugins in their
own `afterPluginsReady`) are guaranteed to exist. A spec contributed later, by
a plugin installed at runtime, is persisted immediately. If a spec still points
at a target nobody registered, notification-backend logs a
`Target type X is not registered` error naming the spec.

notification-backend joins the spec against every resource of
`anomalySystemSubscription.target.targetTypeId` and provisions a
notification group per pair on the spot. If the target declared a
legacy migration, subscribers of the legacy group are seeded onto the
new group exactly once per (spec × resource), tracked in
`subscription_migrations`.

## Dispatch

```ts
await notificationClient.notifyForSubscription({
  specId: anomalySystemSubscription.specId,
  resourceKeys: [systemId],
  excludeUserIds: Array.from(mutedUserIds),    // optional
  title, body, importance, action, collapseKey, subjects,
});
```

notification-backend resolves:

1. Primary group id per resourceKey: `<plugin>.<spec>.<key>`
2. Inherited group ids: walks `notification_resource_parents`, finds
   same-plugin specs targeting parent target types, derives their
   group ids
3. Unions subscribers across all of the above
4. Removes `excludeUserIds`
5. Delivers via in-app + external channels

Enforcement:
- Spec must be registered.
- Spec's `ownerPlugin` must equal the calling service's `pluginId`.
- Every `resourceKey` must be a registered resource of the spec's
  target.

The dispatcher will reject calls that violate any of these.

### External (non-auth-user) audiences

Some audiences are not auth users. notification-backend defines a
`notificationAudienceExtensionPoint`; an owning platform plugin
contributes a sink that receives a `NotificationAudienceEvent`
(carrying the affected `systemIds` and the source `sourcePluginId`)
once per `notifyForSubscription`. Status pages contribute such a sink
for their anonymous email subscribers, applying their own send-time
system scoping AND per-subscription category (`sourcePluginId` mapped to
incident / maintenance / health) and system scope. See
[Status pages -> Anonymous email subscriptions](/checkstack/developer-guide/architecture/status-pages/#anonymous-email-subscriptions).

### Read access to resource-tied groups

A notification group that belongs to a resource (a spec group
`<ownerPlugin>.<localId>.<resourceKey>`, or a legacy group matching the
target's `legacyGroupIdTemplate`) is only:

- listed by `getGroups` and `listNotificationResources`,
- subscribable through `subscribe` (otherwise `NOT_FOUND`), and
- delivered by `notifyForSubscription`

for users and applications that can READ that resource. Delivery re-checks
access at fan-out time against the resource(s) each subscriber is reached
through (its own group or an inherited parent group), so a subscriber who
lost access, or who subscribed before this check existed, stops receiving
notifications without any migration. Service callers are not filtered.

notification-backend does not know who may read a resource, so it defines
`notificationResourceAccessExtensionPoint` and the plugin that OWNS a target
type contributes a resolver for it. A plugin can only govern its own target
types (`<pluginId>.<localId>`). Resolver errors fail closed. Targets with no
resolver keep the previous behavior (everyone authenticated). Catalog
contributes the resolver for `catalog.system` and `catalog.group`, applying
the same global-rule plus team-grant decision as its own read endpoints
(including private systems).

```ts
import { notificationResourceAccessExtensionPoint } from "@checkstack/notification-backend";

env.getExtensionPoint(notificationResourceAccessExtensionPoint)
  .register(
    {
      targetTypeIds: ["my-plugin.widget"],
      // principal.accessRules is set on the request path and undefined at
      // dispatch fan-out (look the rules up yourself, batched).
      async filterReadable({ targetTypeId, principals, resourceKeys }) {
        const readable = new Map<string, Set<string>>();
        for (const p of principals) {
          readable.set(p.userId, new Set(await readableWidgets(p, resourceKeys)));
        }
        return readable;
      },
    },
    pluginMetadata,
  );
```

## Frontend

The frontend renders no per-spec rows in plugin code. Every host
surface - the system page's Settings tab, the Systems page's grouped view (both the group
header and each system row), dashboard group cards, future SLO pages
 - mounts a single component:

```tsx
<NotificationSubscriptionsManager
  target={catalogSystemTarget}
  resource={{ systemId, systemName }}
/>
```

Inside, the dialog calls `notificationClient.listSubscriptionSpecs`,
filters by `target.targetTypeId`, and renders one row per registered
spec using the spec's `display` metadata (title, description,
iconName). The spec registry - populated server-side from each
plugin's `register` call on the extension point - is the **single source of
truth** for which notification types exist. A plugin that registers a
backend spec automatically gets a row in every host surface; no
frontend extension to remember.

A bulk "Subscribe to all / Unsubscribe from all" toolbar at the top of
the dialog operates on the primary (resource-level) groupIds only.

### Inherited-from-group indication

At a resource whose target declares `parents` (e.g. `catalog.system`,
whose parent is `catalog.group`), the manager also calls
`notificationClient.resolveSubscriptionInheritance`:

```ts
const inheritance = await notificationClient.resolveSubscriptionInheritance({
  targetTypeId: catalogSystemTarget.targetTypeId,
  resourceKey: systemId,
});
// → [{ specId, groupId, inheritance: [{ groupId, label }] }, ...]
```

This is a **structural** read - the target-graph shape plus parent
display labels, the same answer for every user. It reuses the exact
inheritance derivation the dispatcher uses (`resolveInheritedGroups`,
whose pure join is `mapInheritedGroups`), so the row can never disagree
with what dispatch would actually deliver. Per-user "am I subscribed?"
flags still come from `getMySubscriptionStatus`: the manager folds the
inherited parent group ids into that one batch call.

Each row then shows an "Inherited from: `<group>`" hint when the user is
reachable via a parent group rather than a direct subscription, with an
"Override here" action that creates a granular, resource-only
subscription alongside the inherited group coverage. Group bells (a
target with no parents) get an empty `inheritance` array and render
unchanged.

### Sub-controls (optional)

Specs that want sub-granularity (anomaly's per-field mute list, future
severity/channel filters) contribute a React component as a metadata-only
extension of `SubscriptionSubControlsSlot` in the plugin's `extensions`:

```ts
// anomaly-frontend
ext.metadata(SubscriptionSubControlsSlot, {
  id: "subscription-sub-controls.system",
  metadata: subscriptionSubControls({
    spec: anomalySystemSubscription,
    component: AnomalyFieldMuteList,
  }),
}),
```

The manager looks up the component by `specId` and renders it inline
beneath the row when the user expands "Details". This is the only
React most plugins write - and only when sub-granularity is needed.

## Why this design

- **No groupId strings in plugin code.** Authoring a spec means
  picking a localId and a target object; everything else is derived.
  Renames of a target's pluginId propagate; typos in the namespace
  are impossible.
- **Init-order is derived, not authored.** The plugin loader reads
  each declared spec's `target.ownerPlugin` and orders the emitter
  after the owner automatically. Adding a new emitter against an
  existing target type is zero coordination work; switching a spec
  to a different target type re-derives the dep on next start.
- **Lifecycle is centralized.** Every plugin used to ship its own
  `notification-groups.ts` with `ensure*` / `delete*` / `bootstrap*`
  helpers - ~200 lines duplicated four times. All of it now lives in
  `subscription-engine.ts`.
- **Inheritance walks once, server-side.** The dispatch path used to
  contain a `for (const sid of systemIds) { await
  catalogClient.listSystemGroups(...) }` loop in incident, maintenance,
  and healthcheck. notification-backend now reads from
  `notification_resource_parents` directly and resolves all
  inheritance in one query.
- **Enforced display metadata.** The dispatcher validates every
  spec/resource at delivery time; the audit/settings UI joins
  groupIds against the spec registry to produce correct labels even
  for plugins whose frontend isn't loaded.
- **Spec registry drives the UI.** The subscription manager dialog
  reads `listSubscriptionSpecs` instead of relying on each plugin
  to register a frontend slot extension. A plugin that registers a
  backend spec automatically gets a row in every host surface - no
  parallel frontend wiring to forget, no silent drift between the
  spec registry and what the dialog renders.
- **Open for extension.** A new plugin defining its own target type
  works without notification-backend changes. SLO could declare
  `slo.objective` tomorrow and emitting plugins could register specs
  against it.

## Existing target types

| Target            | Owner    | Resource shape                       | Parents          |
|-------------------|----------|--------------------------------------|------------------|
| `catalog.system`  | catalog  | `{ systemId, systemName }`           | `catalog.group`  |
| `catalog.group`   | catalog  | `{ groupId, groupName }`             | —                |
| `satellite.satellite` | satellite | `{ satelliteId, satelliteName }` | -                |
| `slo.digest`      | slo      | `{ key, label }` (one resource, `all`) | -              |

## Existing subscription specs

| Spec                  | Owner        | Target           | Sub-controls        |
|-----------------------|--------------|------------------|---------------------|
| `anomaly.system`      | anomaly      | `catalog.system` | per-field mute list |
| `anomaly.group`       | anomaly      | `catalog.group`  | —                   |
| `incident.system`     | incident     | `catalog.system` | —                   |
| `incident.group`      | incident     | `catalog.group`  | —                   |
| `maintenance.system`  | maintenance  | `catalog.system` | —                   |
| `maintenance.group`   | maintenance  | `catalog.group`  | —                   |
| `healthcheck.system`  | healthcheck  | `catalog.system` | —                   |
| `healthcheck.group`   | healthcheck  | `catalog.group`  | —                   |
| `dependency.system`   | dependency   | `catalog.system` | —                   |
| `dependency.group`    | dependency   | `catalog.group`  | —                   |
| `satellite.connection` | satellite   | `satellite.satellite` | -              |
| `slo.digest`          | slo          | `slo.digest`     | -                   |

A target with a single resource works as a global subscription: `slo.digest` has one resource (`all`, "All SLOs"), because the weekly digest summarizes every objective. slo-backend contributes an access resolver for it, so only holders of the global SLO read (or manage) rule can subscribe and receive it.
