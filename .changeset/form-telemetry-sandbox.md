---
"@checkstack/common": minor
"@checkstack/script-packages-common": minor
"@checkstack/script-packages-frontend": patch
---

The script sandbox policy schema (`sandboxPolicySchema`) carries field hints: labelled enums, CPU time as a duration in seconds and byte caps with units. `@checkstack/script-packages-common` adds `sandboxPolicyForm` (the sandbox settings form, byte caps edited in MB) with `sandboxPolicyToFormValue` and `sandboxFormValueToPolicyInput`; the sandbox settings page renders it with `SchemaForm` and inline errors. The package size thresholds use the shared number input. The stored policy shape is unchanged.

Fix: field hints on a `.prefault()`-wrapped field, and on the fields nested inside it, were dropped from the JSON Schema; `toJsonSchema` and `getConfigMeta` now see through `.prefault()`.
