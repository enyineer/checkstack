---
"@checkstack/scripts": major
---

`check:capabilities` has one mode: it fails on any finding. `exitCodeFor` takes only the audit.

BREAKING CHANGES:
- The capability check modes are removed from `exitCodeFor`. Call it with `{ audit }`.
