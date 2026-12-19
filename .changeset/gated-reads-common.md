---
"@checkstack/common": minor
---

Add `planProcedureAccess` / `decideProcedureAccess`, the one procedure-access evaluator the real frontend access API and the test personas both run (a procedure without an access rule is decided by its user type and never throws), `readsGate` (the host gate of an extension's declared `reads`), and `procedureNeedsSignIn` / `procedureIsRuleless`.
