---
"@checkstack/incident-frontend": minor
"@checkstack/maintenance-frontend": minor
"@checkstack/catalog-frontend": minor
"@checkstack/satellite-common": minor
"@checkstack/satellite-frontend": minor
"@checkstack/ai-frontend": patch
"@checkstack/ui": minor
---

One inline error model and caller-scoped pickers across the editors.

- Incident and maintenance editors pick affected systems with the caller-scoped `ScopedResourcePicker`; the maintenance editor gains a duration field that keeps start and end in step. Save errors show in the dialog.
- Catalog system, group and environment editors show name, custom field and save errors inline; custom fields use the shared `KeyValueEditor`, and the contact user picker searches the directory instead of listing every user.
- Satellite create and edit dialogs validate inline against the contract schemas (now exported from `@checkstack/satellite-common`), and the offline tolerance is a `DurationInput` with presets.
- `KeyValueEditor` takes `keyLabel`, `valueLabel`, `addLabel` and `emptyText`, labels each row for screen readers, and marks a duplicate key inline.
- The skill editor shows missing fields inline instead of in a toast.
