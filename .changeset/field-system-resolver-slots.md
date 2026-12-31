---
"@checkstack/automation-common": major
"@checkstack/healthcheck-frontend": major
"@checkstack/catalog-common": major
"@checkstack/healthcheck-common": major
"@checkstack/incident-common": major
"@checkstack/maintenance-common": major
"@checkstack/dependency-common": major
"@checkstack/tracestream-common": major
"@checkstack/logstream-common": major
"@checkstack/metricstream-common": major
"@checkstack/tracestream-backend": major
"@checkstack/logstream-backend": major
"@checkstack/metricstream-backend": patch
"@checkstack/catalog-frontend": minor
"@checkstack/automation-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/catalog-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/maintenance-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/notification-backend": patch
"@checkstack/automation-backend": patch
---

Replace the two options-resolver slots with `field.resource` and the one `OptionsResolverSlot`. Config fields that hold the id of a system, health check, incident, maintenance, dependency or stream now render the caller-scoped resource picker, so a picker only offers what the signed-in user may read and keeps a selection that is no longer visible. User, trace service and span, log pattern and variable, metric name and label, and automation state lists are typed `defineOptionsResolver` references contributed once through `OptionsResolverSlot`; the health-check editor hands them the strategy config as form host values. Stored configs are unchanged.

BREAKING CHANGES:
- `AutomationOptionsResolverSlot` and `AutomationOptionsResolverContext` are removed from `@checkstack/automation-common`. Contribute options lists through `OptionsResolverSlot` (`@checkstack/frontend-api`); entity link builders take `AutomationEntityLinkContext`. `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER` is now a `defineOptionsResolver` reference.
- `HealthCheckConfigOptionsResolverSlot` and `ConfigOptionsResolverContext` are removed from `@checkstack/healthcheck-frontend`. Contribute through `OptionsResolverSlot` and read the strategy config from `hostValues`.
- `CATALOG_SYSTEM_OPTIONS_RESOLVER`, `HEALTHCHECK_CONFIGURATION_OPTIONS_RESOLVER`, `INCIDENT_OPTIONS_RESOLVER`, `MAINTENANCE_OPTIONS_RESOLVER`, `DEPENDENCY_OPTIONS_RESOLVER` and the stream `*_STREAM_OPTIONS_RESOLVER` constants are removed. Declare the field as `field.resource({ type, action })` or `"x-resource": { type, action }` with the owner's resource type.
- The other stream resolver constants (`TRACESTREAM_SERVICE_OPTIONS_RESOLVER`, `LOGSTREAM_PATTERN_OPTIONS_RESOLVER`, `METRICSTREAM_METRIC_NAME_OPTIONS_RESOLVER`, ...) are now `defineOptionsResolver` references; use `.id` in a raw `"x-options-resolver"` hint.
- `STREAM_OPTIONS_RESOLVER` is no longer exported from `@checkstack/tracestream-backend` and `@checkstack/logstream-backend`, nor `PATTERN_OPTIONS_RESOLVER` from `@checkstack/logstream-backend`.
