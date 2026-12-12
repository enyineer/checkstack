---
"@checkstack/backend-api": minor
"@checkstack/test-utils-backend": minor
"@checkstack/scripts": patch
---

Add `ContractRouter<C>`, the type of the router `implementContract(contract)` builds and `rpc.registerRouter` takes. Annotating a router factory with it keeps the emitted declaration portable in an isolated install (TS2883). `callRouter` accepts a router entry typed this way (a possibly lazy procedure). Scaffolded packages declare `@types/bun`, which the shared tsconfigs load, and the scaffolded router factory is annotated, so a plugin installed from npm typechecks and packs.
