---
"@checkstack/common": major
"@checkstack/auth-frontend": patch
"@checkstack/test-utils-frontend": patch
"@checkstack/api-docs-backend": patch
"@checkstack/auth-backend": patch
"@checkstack/ai-backend": patch
"@checkstack/triage-frontend": patch
---

A procedure with no access rule no longer crashes a page. `resolveProcedureGate` threw for such procedures, so in rc.5 the system Checks tab ("Plugin contribution healthcheck.system-tab.checks failed to load") and the guest Home section crashed. It now returns a typed rule-less gate that every caller must handle, and the real access API agrees with the test persona API: a rule-less procedure admits every caller its userType admits, and a post-filtered read that needs sign-in no longer admits a guest.

BREAKING CHANGES:
- `resolveProcedureGate` and `resolveCallGate` return `ResolvedProcedureGate` (`ProcedureGate | NoRuleGate`) instead of throwing for a procedure with no access rule. Narrow on `kind === "noRule"` before reading `accessRule`.
