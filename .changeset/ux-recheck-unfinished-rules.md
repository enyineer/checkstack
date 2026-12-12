---
"@checkstack/common": minor
"@checkstack/healthcheck-common": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-frontend": patch
---

Test now runs without unfinished rules (an empty group, a rule with no value) and says which it skipped in words, instead of failing with a raw schema path.
