---
"@checkstack/notification-backend": major
"@checkstack/status-page-backend": patch
---

Notification audience sinks declare the resource type they key on, so notification-backend names no domain type.

BREAKING CHANGES:
- `NotificationAudienceSink` requires `resourceType`. The sink event's `systemIds` is replaced by `resourceIds`: the affected ids of the sink's own resource type.
