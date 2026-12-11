---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-frontend": minor
"@checkstack/catalog-common": minor
"@checkstack/catalog-backend": minor
"@checkstack/catalog-frontend": minor
"@checkstack/incident-common": minor
"@checkstack/incident-backend": minor
"@checkstack/incident-frontend": minor
"@checkstack/maintenance-common": minor
"@checkstack/maintenance-backend": minor
"@checkstack/maintenance-frontend": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/healthcheck-frontend": minor
"@checkstack/anomaly-common": minor
"@checkstack/anomaly-backend": minor
"@checkstack/anomaly-frontend": minor
"@checkstack/dependency-common": minor
"@checkstack/dependency-backend": minor
"@checkstack/dependency-frontend": minor
"@checkstack/satellite-common": minor
"@checkstack/satellite-backend": minor
"@checkstack/satellite-frontend": minor
"@checkstack/slo-common": minor
"@checkstack/slo-backend": minor
"@checkstack/slo-frontend": minor
---

Follow what you care about. Notification subscriptions are replaced by one
Follow control: follow a system, a group, an incident, a maintenance window, a
health check, a satellite, or everything, choose which alerts (incidents,
maintenance, health status, anomalies, dependency impact, ...), a minimum
importance, or mute one thing. A follow on a group covers its systems, a
system covers its incidents and checks, and every row shows when it is
covered ("Following via Production"). The Follow button sits wherever the
thing is shown, and Settings > Notifications > Following lists everything you
follow.

Existing subscriptions are converted to follows once, on upgrade, so nobody
gains or loses a notification.

Plugins make their notifications followable with `defineNotificationTarget`,
`createAlertTypeFactory(...).defineAlertType(...)`, the
`notificationFollowExtensionPoint` (`registerTarget`, `registerAlertType`) and
`notifyFollowers({ alertTypeId, about: [alertType.about(target, key, { parents })] })`.
Frontends use `<FollowButton>`, `FollowStatesProvider` and `FollowDetailsSlot`
from `@checkstack/notification-frontend`.

BREAKING CHANGES:
- Removed `getGroups`, `getSubscriptions`, `subscribe`, `unsubscribe`, `getMySubscriptionStatus`, `registerSubscriptionSpec`, `listSubscriptionSpecs`, `resolveSubscriptionInheritance` and `notifyForSubscription` from the notification contract. Use `listMyFollows`, `setFollow`, `unfollow`, `getFollowStates`, `registerAlertType` / the follow extension point, `listAlertTypes` and `notifyFollowers`.
- Removed `createSubscriptionFactory` / `defineSubscription` and every `*SystemSubscription` / `*GroupSubscription` export. Use the plugin's alert type (`incidentAlertType`, `maintenanceAlertType`, `healthStatusAlertType`, `anomalyAlertType`, `dependencyAlertType`, `satelliteAlertType`, `sloDigestAlertType`).
- Removed `legacy` / `legacyGroupIdTemplate` from notification targets.
- Removed `NotificationSubscriptionsManager`, `SubscriptionRow`, `BulkSubscriptionStatusProvider` and `SubscriptionSubControlsSlot` from `@checkstack/notification-frontend`. Use `FollowButton`, `FollowStatesProvider` and `FollowDetailsSlot`.
- `removeNotificationResource` returns `{ removedFollows }`.
