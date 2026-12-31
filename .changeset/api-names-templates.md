---
"@checkstack/scripts": patch
---

Scaffold plugins with the final names of the 1.0 contracts

`bun run create` writes plugins that name their plugin once, use local ids and `label`, and import shared types from `@checkstack/common`. The capabilities template no longer drops the manage capability.
