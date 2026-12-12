---
"@checkstack/ui": minor
---

Add `ResultValue`, the value tree without a verdict, for payloads and data that are not test results. Custom result views now receive the standard sections as `standard`. `ScriptTestPanel` renders its result in `ResultViewer`: return value, stdout and stderr appear as sections, with a verdict and a run-again action.
