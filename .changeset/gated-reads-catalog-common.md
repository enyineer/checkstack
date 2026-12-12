---
"@checkstack/catalog-common": major
---

System hub tabs and sections derive their state from a gated read (`systemTabStateOfRead`): a denied read hides the tab, a failed read keeps it visible so its body can show the error. `defineSystemTab` / `defineSystemTabSection` add the source procedure to the extension's `reads` and accept `reads` / `optionalReads` for the body's other reads.

BREAKING CHANGES:
- `SystemTabHookSource.useData` returns a `GatedRead<TData>` instead of `{ data, isLoading }`.
