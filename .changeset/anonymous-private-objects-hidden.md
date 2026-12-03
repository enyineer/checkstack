---
"@checkstack/backend-api": minor
"@checkstack/auth-common": minor
"@checkstack/auth-backend": patch
"@checkstack/backend": patch
"@checkstack/catalog-common": patch
"@checkstack/command-backend": patch
"@checkstack/slo-backend": patch
"@checkstack/healthcheck-backend": patch
---

Hide team-private objects from anonymous visitors on every read path. No configuration changes are needed.

Before, an anonymous caller was decided by the `anonymous` role's global rule alone, so a team-private system, health check, SLO, or group was visible to logged-out visitors whenever that role held the read rule. Anonymous callers hold no team grants, so they now see an object only when the role holds the rule AND the object is not private. Public (non-private) objects stay visible exactly as before, and public status pages are unaffected.

- `backend-api`: new `AuthService.filterPublicObjectIds({ objectType, objectIds })` returns the ids without the privacy marker (order preserved, fails closed). The RPC middleware applies it to every anonymous `idParam`, `listKey`, `recordKey`, and `parentScope` check. Custom `AuthService` implementations (test fakes) must add the method.
- `auth-common`: new service-only `listPrivateObjectIds({ objectType })` procedure and the `privateObjectIdsCacheKey` shared cache key.
- `auth-backend`: serves `listPrivateObjectIds` cache-first on the shared platform cache and invalidates the per-type entry on `setObjectPublic`, a private `setOwner`, and `deleteObjectRelations`.
- `backend`: the auth client reads the per-type private-id set from the shared cache and falls back to the S2S call on a miss.
- `catalog-common` (`filterCatalogIdsForCaller`), `command-backend` (command palette search), `slo-backend` (cross-system SLO lists), and `healthcheck-backend` (`getHistory` / `getRunStats`): their anonymous fallbacks now hide private objects too.

State and scale: the source of truth is the shared `relation_tuple` table; the per-type private-id set is cached only on the shared platform cache (60s TTL safety net) and invalidated cluster-wide on every privacy write, so every pod returns the same answer.
