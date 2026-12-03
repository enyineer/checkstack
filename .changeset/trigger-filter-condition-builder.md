---
"@checkstack/automation-frontend": minor
"@checkstack/template-engine": minor
"@checkstack/ai-backend": patch
---

Trigger filters get a condition builder and immediate autocomplete.

- **Fix:** the trigger `filter` and `wait_for_trigger` `filter` fields only offered suggestions after typing `{{`, yet reject `{{ }}` as invalid. They now autocomplete bare payload paths as soon as the field is focused or typed into, and never insert `{{ }}`.
- **New:** filters are edited as conditions by default: pick a payload field (the list opens immediately), an operator (equals, does not equal, is one of, is none of, contains, does not contain, less/greater than, is set, is not set) and a value. Value inputs follow the field's schema (dropdowns for enums and booleans, number inputs for numbers). Conditions combine with "all" or "any".
- The builder writes an ordinary bare expression, so the stored definition / YAML / GitOps shape is unchanged. Existing filters load into the builder when they fit it; anything else (nested groups, field-to-field comparisons, other filters) opens in the **Expression** tab and is kept verbatim.
- A `wait_for_trigger` filter's field list now comes from the awaited event's payload, which is the only scope it is evaluated against.
- `@checkstack/template-engine`: new `contains` filter (`value | contains(needle)`): substring match for strings, membership for arrays, `false` (never an error) for anything else.
- `@checkstack/ai-backend`: regenerated docs index for the condition builder and `contains` filter documentation.
