---
"@checkstack/common": minor
"@checkstack/healthcheck-backend-api": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-http-backend": patch
---

Multi-step HTTP checks hide secrets in every form and still grade their rules correctly.

- A secret is also hidden in the run where it appears URL-encoded or escaped inside JSON.
- A rule on a hidden value is graded on the real value. Before, it was graded on the dots that replace it, so it could fail or pass by mistake.
- Plugin authors: a collector can grade its own derived rules while it still has the real values, and report the outcomes with the optional `settledRuleStates`. `evaluateAssertionSet` takes them as `settledStates`.
