---
"@checkstack/catalog-common": minor
"@checkstack/catalog-backend": minor
"@checkstack/catalog-frontend": minor
---

Environment key/value fields now follow the attach rule.

**BREAKING CHANGES:** `listEnvironments`, `getEnvironment`, and `getSystemEnvironments` now return an environment's `metadata` (its key/value custom fields) only to callers who could attach a system to it: anyone who manages at least one system (global `catalog.system.manage` or a team manage grant on any system, since attaching is authorized by the system alone), holders of the global `catalog.environment.manage` rule, and editors of that environment. Everyone else, including anonymous callers and catalog-only viewers, gets `metadata: null` plus the new `fieldsHidden: true` flag. Environment ids, names, descriptions, and members stay public. Service reads (`resolveEnvironments`, `resolveSystemEnvironments`) and health-check run-time templating are unaffected.

The rule lives in one place, `decideEnvironmentFieldsScope` / `scopeEnvironmentFieldsForCaller` in `@checkstack/catalog-common`, with behavioral tests per principal, an `accessNote` on each affected procedure, and a contract drift guard tying it to the `setSystemEnvironments` attach gate.

Team members who attach their systems to an environment another team owns can now see its values: rows on **Catalog -> Environments** they cannot edit (or that are GitOps-managed) offer a read-only **View fields** action, and rows whose fields are withheld show them as hidden instead of "0".

State: no new state; the verdict is computed per request from the shared `relation_tuple` grants and the caller's global rules, so every pod returns the same answer.
