---
"@checkstack/ui": minor
"@checkstack/auth-frontend": minor
"@checkstack/dashboards-frontend": patch
---

Add shared form primitives to `@checkstack/ui`: `NumberInput` (a text input with numeric keyboard that commits on blur or Enter, with bounds, integer mode and a unit suffix) and `FormRow` / `FieldGroup` (a labelled row with hint and inline error, and a titled group). Add `ResourceSelect` to `@checkstack/auth-frontend`: a caller-scoped picker over `auth.pickResources` that every `field.resource` field now renders through.

The dashboards panel editor and the built-in visualization option editors use these primitives instead of their private `Field`, `NumberField` and `OptionGroup` helpers; number options no longer accept a time-like value through a raw number input.
