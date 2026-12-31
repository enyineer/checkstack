---
"@checkstack/backend-api": major
"@checkstack/common": major
---

Make `instanceAccess` a discriminated union on `by`, add the `listFilter` mode and require `docs`/`ai` by type.

`instanceAccess` now has one variant per mode: `global`, `id` (`param`), `listFilter`, `record` (`key`), `create`, `parent` (`type`, `idParam`), `parentRecord` (`type`, `key`), `bulk` (`idsParam`), `type` and `object`. A procedure on a `defineResource` rule must declare a mode (compile error otherwise). Resource types in modes are the branded `ResourceType`; platform packages use `foreignResourceType({ qualified })`. `listFilter` resolves the caller's `ReadScope`; handlers apply it in SQL with `readScopeOf` and `readScopeSql`, so filtering happens before limit/offset and totals are exact. `docs` and `ai` are required by type on user, public and authenticated procedures. `rpc.registerRouter` registers the access rules the contract uses; `registerAccessRules` is only for rules no procedure carries. Access rules carry `qualifiedId`. Rule ids, resource types and persisted grants are unchanged (no migration).

BREAKING CHANGES:
- The old `instanceAccess` object forms are removed: `idParam` becomes `{ by: "id", idParam }`, `create: {...}` becomes `{ by: "create", ... }`, `parentScope` becomes `{ by: "parent", type, idParam }` or `{ by: "parentRecord", type, key }`, `bulkManage: { idsParam }` becomes `{ by: "bulk", idsParam }`, `typeScoped` becomes `{ by: "type" }`, `global: true` becomes `{ by: "global" }`.
- `listKey` is removed. Use `{ by: "listFilter" }` and apply `readScopeOf({ context })` in the query. `context.listAccess`, `readableIdPage` and `fillReadablePage` are removed.
- `recordKey` is now `{ by: "record", key }` and only for records keyed by the rule's own resource ids. A record keyed by parent ids (for example system ids) must use `parentRecord`.
- `qualifyAccessRuleId` is removed. Use `rule.qualifiedId`.
- `ai` and `docs` are required on every `user`, `public` and `authenticated` procedure; a `service` procedure may not carry `ai`.
