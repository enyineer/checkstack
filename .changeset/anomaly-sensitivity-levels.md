---
"@checkstack/anomaly-common": major
"@checkstack/anomaly-backend": major
"@checkstack/anomaly-frontend": minor
"@checkstack/common": minor
---

Anomaly field sensitivity is a labelled level, and the per-field overrides editor is built on the shared field system.

- A field override's `sensitivity` is one of `very-high`, `high`, `normal`, `reduced`, `low`, `very-low`, `minimal` (most to fewest alerts) instead of a free multiplier. A number is still accepted on input (older API calls and GitOps files) and read as the nearest level.
- Stored anomaly templates and assignments move to settings version 2: the `0010_sensitivity_levels` migration converts every stored numeric sensitivity to its level, and version 1 records are also migrated on read.
- The per-field form is one definition, `anomalyFieldConfigForm` in `@checkstack/anomaly-common`, used by the editor, the AI tools and GitOps. The editor shows each field's effective values, writes only what you change, keeps the relative change floor as a percentage, and shows validation problems on the field instead of in a toast.
- `x-anomaly-sensitivity` on a result schema is typed as `AnomalySensitivityMultiplier` (`@checkstack/common`), so a plugin default off the level scale is a compile error.

BREAKING CHANGES:
- `AnomalyFieldConfig.sensitivity` and `PartialAnomalySettings.sensitivity` are now `AnomalySensitivity` levels, not numbers. Use `sensitivityMultiplier(level)` for the band multiplier and `sensitivityFromMultiplier(n)` to convert an old number.
