---
"@checkstack/dependency-backend": patch
---

- Two dependencies added at the same time can no longer form a cycle.
- Evaluating transitive dependency warnings takes time in proportion to the number of dependencies, also in layered graphs.
- Deleting a dependency or a system takes back the stored impact, so a later outage is announced again.
