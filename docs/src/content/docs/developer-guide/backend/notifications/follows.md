---
title: "Follows and alert types"
description: "How users choose what they hear about, and how a plugin makes its notifications followable: targets, alert types, dispatch and the Follow button."
---

Users decide what they hear about by **following** things: a system, a group,
an incident, a health check, a satellite, or everything. A plugin makes its
notifications followable by declaring what they are about; the notification
platform decides who receives each one. This page shows the plugin side.

## The model

- A **target type** is a kind of thing people can follow, such as
  `catalog.system` or `incident.incident`. Its resources have a key and a
  label, and may have parents (a system belongs to groups).
- An **alert type** is a kind of notification a plugin sends, such as
  `incident.incidents` or `healthcheck.health`. It is **about** one or more
  target types.
- A **follow** is one row per user and resource: `follow` or `mute`, which
  alert types (all, or a list), and a minimum importance
  (`info`, `warning`, `critical`). The implicit resource
  `notification.everything` is the parent of every top-level resource, so
  "follow everything" is an ordinary follow.

When a plugin sends an alert about a resource, the platform walks every path
from the resource up to everything. On each path the nearest setting that
covers the alert type decides: a mute blocks, a follow below its importance
floor blocks, any other follow delivers. A user receives the alert when any
path delivers. Settings that do not cover the alert type are skipped, so a
user can follow a group for incidents and still mute one system.

```ts
// core/notification-common/src/follows.ts
export function decideFollow(args: {
  subject: FollowSubject;
  graph: FollowGraph;
  settingOf: (ref: FollowRef) => FollowSetting | undefined;
  alertTypeId: string;
  importance?: FollowImportance;
}): { result: "deliver" | "blocked"; at: FollowRef } | { result: "none" };
```

The Follow button shows the same decision, computed on the server by
`getFollowStates`, so a system in a followed group shows "Following via
Production" without the client knowing about groups.

## Define a target

Put the target in your `*-common` package. The key and label functions type
the resource, and `localId` becomes part of the target's type, so passing the
wrong target to an alert type is a compile error.

```ts
// incident-common/src/notifications.ts
export const incidentTarget = defineNotificationTarget({
  pluginMetadata,
  localId: "incident", // targetTypeId: "incident.incident"
  resourceKind: "incident",
  keyOf: ({ incidentId }: { incidentId: string; title: string }) => incidentId,
  labelOf: ({ title }: { incidentId: string; title: string }) => title,
  // The type of its parents. An incident's systems are passed per alert.
  parents: { targetTypeId: catalogSystemTarget.targetTypeId },
  // The page that shows one incident: Settings > Following links each row to it.
  linkOf: (incidentId) => resolveRoute(incidentRoutes.routes.detail, { incidentId }),
});
```

`linkOf` is stored as a path template when the target is registered, so the
key may only appear as a path segment or query value. Every target in the
repository declares one; `scripts/notification-follows.test.ts` checks it.

Long-lived resources with stable parents (systems in groups) are kept in the
platform's resource registry by their owner:

```ts
await notificationClient.upsertNotificationResource({
  targetTypeId: catalogSystemTarget.targetTypeId,
  resource: { resourceKey: system.id, displayLabel: system.name },
});
await notificationClient.setNotificationResourceParents({
  childTargetTypeId: catalogSystemTarget.targetTypeId,
  childResourceKey: system.id,
  parents: groupIds.map((id) => ({
    parentTargetTypeId: catalogGroupTarget.targetTypeId,
    parentResourceKey: id,
  })),
});
// On delete: also removes everyone's follows of the resource.
await notificationClient.removeNotificationResource({
  targetTypeId: catalogSystemTarget.targetTypeId,
  resourceKey: system.id,
});
```

Short-lived resources (an incident, a check run against a system) do not need
stored edges: pass their parents inline with each alert and Follow button.

## Define an alert type

```ts
// incident-common/src/notifications.ts
const { defineAlertType } = createAlertTypeFactory(pluginMetadata);

export const incidentAlertType = defineAlertType({
  localId: "incidents", // alertTypeId: "incident.incidents"
  about: [incidentTarget],
  display: {
    title: "Incidents",
    description: "Incidents reported, updated and resolved.",
    iconName: "AlertTriangle",
  },
});
```

An alert type is followable on the targets it is about, their ancestor types
(an incident's systems and their groups) and everything.

## Register both in the backend

```ts
// incident-backend/src/index.ts
import { notificationFollowExtensionPoint } from "@checkstack/notification-backend-api";

register(env) {
  const follows = env.getExtensionPoint(notificationFollowExtensionPoint);
  follows.registerTarget(incidentTarget);
  follows.registerAlertType(incidentAlertType);
}
```

Registration is buffered and stored once every plugin is ready, targets
first. A plugin can only register its own targets and alert types.

## Dispatch

```ts
await notificationClient.notifyFollowers({
  alertTypeId: incidentAlertType.alertTypeId,
  about: [
    incidentAlertType.about(incidentTarget, incident.id, {
      parents: incident.systemIds.map((id) => followRef(catalogSystemTarget, id)),
    }),
  ],
  title: `Incident: ${incident.title}`,
  body: message,
  importance: "critical",
  action: { label: "Open incident", url: incidentUrl },
});
```

`about` lists what the alert is about. Followers of the incident, of any of
its systems, of those systems' groups, and of everything receive it, unless a
mute on the way blocks them. Inline `parents` replace the stored edges of
that resource for this alert. An empty `about` reaches only followers of
everything. `about(...)` only accepts a target the alert type is about:

```ts
// @ts-expect-error - incidentAlertType is not about satellites
incidentAlertType.about(satelliteTarget, "s1");
```

### Environments, idempotency and default followers

A follow can be limited to some environments (`environmentIds`, plus
`includeUnscoped` for alerts tied to no environment). Pass the environment an
alert belongs to as `originEnvironmentId`; omit it for an alert tied to no
environment. A follow with `environmentIds` only matches an alert of one of
those environments, or an environment-less alert when `includeUnscoped` is
true. The same decision drives the button state and the dispatch, so they
cannot disagree.

Two optional fields make a sender retry-safe and let platform alerts reach
admins without a follow:

```ts
await notificationClient.notifyFollowers({
  alertTypeId: satelliteAlertType.alertTypeId,
  about: [satelliteAlertType.about(satelliteTarget, satellite.id)],
  title: "Satellite offline",
  body,
  // The same key twice delivers to each user once (in-app and channels).
  idempotencyKey: `problem:${problemId}:${seq}`,
  // Delivered when the user has no follow decision at all; a mute still wins.
  defaultFollowerUserIds: adminUserIds,
});
```

The problems platform passes both for you (see
[problems](/checkstack/developer-guide/backend/problems/)).

## Read access

A user only receives an alert about something they can read. The plugin that
owns a target type contributes a resolver for it. The extension point and two
generic resolvers live in `@checkstack/notification-backend-api`, so plugins below
notification-backend in the dependency graph (automation, GitOps, script
packages) can register too:

```ts
import {
  createResourceGatedAccessResolver,
  createRuleGatedAccessResolver,
  notificationResourceAccessExtensionPoint,
} from "@checkstack/notification-backend-api";

const access = env.getExtensionPoint(notificationResourceAccessExtensionPoint);

// Team-scoped resources: global read rule, a grant, or the team's own grant.
access.register(
  createResourceGatedAccessResolver({
    targetTypeIds: [widgetTarget.targetTypeId],
    objectType: widgetResource.type,
    readRule: widgetResource.rules.read,
    authClient, // clients.auth (AuthApi)
  }),
);

// Rule-only resources: the rule for people, a vouching manager for teams.
access.register(
  createRuleGatedAccessResolver({
    targetTypeIds: [queueTarget.targetTypeId],
    readRule: queueAccess.settings.read,
    authClient,
  }),
);
```

Pick the resolver by the rule that gates the target's problems or alerts:

| Target | Resolver | Read rule |
| --- | --- | --- |
| `catalog.system`, `catalog.group` | catalog's own (team grants) | catalog read |
| `automation.automation` | resource-gated | `automation.automation.read` |
| `telemetry.source` | resource-gated | `telemetry.source.read` |
| `satellite.satellite` | rule-gated | satellite read |
| `slo.digest` | rule-gated | SLO read |
| `queue.queue` | rule-gated | queue settings read |
| `gitops.provider` | rule-gated | `gitops.provider.read` |
| `script-packages.packages` | rule-gated | `script-packages.script-packages.read` |
| incidents, maintenances, health checks | none: governed by their catalog system parents | - |

A resolver answers the principal kinds it declares (`principalKinds`, default
`user` and `team`). The platform only hands it principals of a declared kind; a
principal of any other kind (one the platform adds later) is treated as able to
read nothing, so a new kind can never break or wrongly widen an older resolver.
The registry rejects a target type outside the contributing plugin's namespace.

A resource whose type has no resolver is judged by its parents: an incident
is readable when one of its systems is. A resource with no governed type
above it is readable by everyone signed in. Resolver errors fail closed.
`setFollow` applies the same check, so nobody can follow what they cannot see.

### External audiences

Status page email subscribers are not users. notification-backend calls each
`notificationAudienceExtensionPoint` sink once per `notifyFollowers`. A sink
registers the `resourceType` it is scoped by and receives the affected ids of
that type in `event.resourceIds`: the alert's subjects of that type, else the
resources and parents it is about. The notification platform itself names no
domain type:

```ts
env.getExtensionPoint(notificationAudienceExtensionPoint).register({
  id: "subscribers", // qualified as "<pluginId>.subscribers"; names the sink in logs and claims
  resourceType: "catalog.system",
  deliver: async ({ event, signal }) => {
    await notifySubscribers({
      title: event.title,
      body: event.body,
      systemIds: event.resourceIds,
      signal,
    });
    return { delivered: 1 }; // optional: for the delivery log
  },
});
``` With an `idempotencyKey` the fan-out happens at most once per (sink, key):
each sink claims its own (sink id, key) in
`notification_audience_dispatches` before it runs, so a retried call on any pod
emails nobody twice. A send that fails releases its claim, and `notifyFollowers`
throws an error naming the failed sinks AFTER the in-app/user deliveries, so the
outbox retry with the same key attempts the failed sinks again while the sinks
that already succeeded stay claimed (claims are pruned with the team delivery
rows). See
[Status pages](/checkstack/developer-guide/architecture/status-pages/#anonymous-email-subscriptions).

## Frontend

Put the Follow button wherever the thing is shown, not only in the catalog:

```tsx
import { FollowButton, FollowStatesProvider } from "@checkstack/notification-frontend";

// A page header
<FollowButton
  target={incidentTarget}
  resourceKey={incident.id}
  label={incident.title}
  parents={incident.systemIds.map((id) => followRef(catalogSystemTarget, id))}
/>

// A list page: follow one alert type everywhere
<FollowButton everything alertType={incidentAlertType} />

// Table rows: icon only, one request for the whole table
const items = useMemo(() => systems.map((s) => followRef(catalogSystemTarget, s.id)), [systems]);
<FollowStatesProvider items={items}>
  {systems.map((s) => (
    <FollowButton key={s.id} compact target={catalogSystemTarget} resourceKey={s.id} label={s.name} />
  ))}
</FollowStatesProvider>
```

The button renders nothing for guests. Its menu lists the alert types
followable on the resource, the importance floor and Mute. Pass
`environments={[{ id, label }]}` to add the Environments part (All / Only
some, "Also problems not tied to an environment") and the "still reaches you
through" lines for environments a broader follow keeps sending. Settings >
Notifications > Following lists everything a user follows.

### Extra controls in the menu

A plugin can add controls for one alert type on one target type, shown in the
Follow menu while that alert type is on. Anomaly detection uses this for its
per-metric mute list:

```ts
// FollowDetailsSlot and followDetails come from "@checkstack/notification-common".
ext.metadata(FollowDetailsSlot, {
  id: "follow-details.anomaly-system",
  metadata: followDetails({
    alertType: anomalyAlertType,
    target: catalogSystemTarget,
    component: AnomalyFieldMuteList, // receives { resourceKey }
  }),
}),
```

## Upgrading from subscriptions

Before 1.0 users subscribed to notification groups per plugin and resource
(`incident.system.<id>`). An alert type that replaces such specs names them:

```ts
defineAlertType({
  localId: "incidents",
  about: [incidentTarget],
  display: { title: "Incidents" },
  replacesSpecLocalIds: ["system", "group"],
});
```

When it is first registered, the platform converts every subscriber of
`incident.system.<id>` and `incident.group.<id>` into a follow of that system
or group for this alert type, once (recorded in
`notification_follow_migrations`). Nobody gains or loses a notification.

## Existing targets and alert types

| Target | Owner | Parent type |
|---|---|---|
| `catalog.system` | catalog | `catalog.group` |
| `catalog.group` | catalog | - |
| `incident.incident` | incident | `catalog.system` |
| `maintenance.maintenance` | maintenance | `catalog.system` |
| `healthcheck.check` | healthcheck | `catalog.system` |
| `satellite.satellite` | satellite | - |
| `slo.digest` | slo | - |

| Alert type | About | Replaces |
|---|---|---|
| `incident.incidents` | incident | `incident.system`, `incident.group` |
| `maintenance.maintenance` | maintenance | `maintenance.system`, `maintenance.group` |
| `healthcheck.health` | system, health check | `healthcheck.system`, `healthcheck.group` |
| `anomaly.anomalies` | system | `anomaly.system`, `anomaly.group` |
| `dependency.impact` | system | `dependency.system`, `dependency.group` |
| `satellite.connectivity` | satellite | `satellite.connection` |
| `slo.digest` | SLO digest | `slo.digest` |
