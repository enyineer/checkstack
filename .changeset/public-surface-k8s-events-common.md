---
"@checkstack/k8s-events-common": major
---

@checkstack/k8s-events-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- Moved to `@checkstack/k8s-events-common/host`, which is for the platform only: `k8sEventsPublicConfigSchema`.
- No longer exported, because no plugin used them: `K8S_EVENTS_MAX_PAGES`, `K8S_EVENTS_PAGE_LIMIT`, `K8S_EVENT_SEVERITY_INFO`, `K8S_EVENT_SEVERITY_WARN`, `K8sEvent`, `K8sEventListSchema`, `K8sEventSchema`, `K8sObjectReferenceSchema`, `buildEventsListUrl`, `effectiveEventTimestamp`, `eventSeverity`, `eventToLogRecord`, `isWithinWindow`, `windowStart`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
