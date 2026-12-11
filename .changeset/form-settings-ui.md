---
"@checkstack/ui": major
---

`SettingsForm` is built on `SchemaForm`: sections, durations, enum labels and bounds come from the schema's `field.*` hints, every problem is listed above the save bar instead of disabling Save, and Discard restores the loaded value. The `variant` prop is removed. `onSave` may return a promise, and `SchemaForm` takes `saving` for a save in flight outside the form.

The generic form renderer edits a plain number whose key names its unit (`timeoutMs`, `retentionDays`, `windowMinutes`) with the duration input, stored in the same unit, and shows a number field's schema bounds as a hint instead of native `min` / `max` attributes.

BREAKING CHANGES:
- The `variant` prop of `SettingsForm` is removed. Drop it; the form always renders the schema-driven layout.
