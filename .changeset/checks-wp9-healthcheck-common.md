---
"@checkstack/healthcheck-common": major
---

The collector editor host's `test` is one mechanism for every step editor. New `CollectorTestRequest`, and the host value gains `unavailableReason`. `result` carries the last result of the whole check next to the item's `values`.

BREAKING CHANGES:
- `CollectorTestState.runTest({ upToStepId })` is replaced by `run({ upToStepId, configPatch, strategyConfigPatch })`, which resolves with the check's result (or `undefined` when the run was not possible).
- `CollectorTestState` requires `result`.
