---
"@checkstack/auth-frontend": major
"@checkstack/triage-common": major
"@checkstack/ui": major
"@checkstack/announcement-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/catalog-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/dependency-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/incident-frontend": patch
"@checkstack/maintenance-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/oncall-frontend": patch
"@checkstack/problems-frontend": patch
"@checkstack/secrets-frontend": patch
"@checkstack/triage-frontend": patch
"@checkstack/voice-frontend": patch
---

Every picker uses `null` for "nothing selected", so the state of one picker fits the next.

BREAKING CHANGES:

- `ResourcePicker`, `DateTimePicker` and `ConnectorTypePicker` in `@checkstack/ui` take `null` instead of `undefined` while nothing is selected, and `ResourcePicker` and `DateTimePicker` report it the same way in `onChange`.
- `ScopedResourcePicker` in `@checkstack/auth-frontend` does the same when it picks one resource.
- The wall-link environment and target pickers (`WallLinkEnvironmentPickerProps`, `WallLinkTargetPickerProps`) take and report `null`.
