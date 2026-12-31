---
"@checkstack/common": minor
"@checkstack/backend-api": minor
"@checkstack/backend": patch
"@checkstack/healthcheck-backend-api": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/integration-backend": patch
"@checkstack/telemetry-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/automation-common": minor
"@checkstack/automation-frontend": patch
"@checkstack/notification-backend": patch
"@checkstack/status-page-backend": patch
"@checkstack/status-page-backend-api": patch
"@checkstack/auth-backend-api": patch
"@checkstack/ui": minor
"@checkstack/auth-frontend": patch
"@checkstack/notification-frontend": patch
"@checkstack/integration-frontend": patch
---

A configuration saved before a limit was tightened keeps working and can be saved again. Before, a health check whose timeout was above the new 10 minute limit failed every run after the upgrade, and other over-limit settings logged "save the config to fix" on every read while the save was refused.

- A limit applies to new values only. A run, a delivery and an automation step use the stored value; an edit is refused only for the field that was changed to something above the limit. The same holds for a manifest in a Git repository that nobody touched.
- New in `@checkstack/common` (and re-exported by `@checkstack/backend-api`): `parseConfigUpdate`, `isUnchangedStoredValue`, and `Versioned.validateUpdate`, `validateStored` and `parseStrictUpdateAssumingV1`. `parseStoredConfig` also tolerates a stored fraction of a field that is an integer now.
- `prepareConfigSubmit`, `useConnectorSetup` and `useSchemaFormSections` in `@checkstack/ui` take the saved config as `stored`.
- `validateDefinition` takes an optional `automationId`, the automation being edited.
