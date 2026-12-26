---
"@checkstack/common": major
"@checkstack/catalog-common": major
"@checkstack/catalog-frontend": minor
"@checkstack/healthcheck-common": major
"@checkstack/healthcheck-frontend": minor
"@checkstack/triage-common": major
"@checkstack/triage-frontend": minor
"@checkstack/telemetry-common": major
"@checkstack/telemetry-frontend": minor
"@checkstack/settings-frontend": minor
"@checkstack/ui": minor
---

Label-like fields of slot metadata, IA nodes, settings groups and field hints are now `Text` (a plain string or a `defineMessages` ref), so a translation provider can be added after 1.0 without another definition change. Readers resolve with `resolveText` / `useText`.

BREAKING CHANGES:

- `@checkstack/common`: `IaLevel1Node.label`, `IaSettingsSection.label`, `SettingsGroupMeta.label` and the return type of `iaNodeLabel()` are `Text` (were `string`). `FieldUi.label/description/placeholder` and `FieldHelp.summary/details/example` are `Text`. The served JSON Schema keeps resolved strings; a message ref also records its key in the new `x-messages` hint.
- `@checkstack/catalog-common`: `SystemTabMetadataBase.label`, `SystemTabEmptyState.title/description`, `SystemTabGlobalLink.label`, `SystemTabSectionMetadata.title`, `SystemActionState.label` and the `title` of the system settings and rail section slots are `Text`.
- `@checkstack/healthcheck-common`: `EditorSavePart.label` and the `label` of `useEditorPartRegistration` are `Text`.
- `@checkstack/triage-common`: `WallLinkViewMetadata.label` is `Text`.
- `@checkstack/telemetry-common`: `SignalsExplorerTab.label` and `StreamSystemLinksSlotContext.title/description` are `Text`.
- A plugin that reads these fields and renders them as a React child must call `resolveText(value)` first.
