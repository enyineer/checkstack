---
"create-checkstack-plugin": patch
"@checkstack/scripts": patch
---

A scaffolded standalone plugin workspace now resolves `@checkstack/eslint-plugin` from the registry, like every other `@checkstack/*` dependency, instead of a hand-pinned range that could name a version that does not exist.
