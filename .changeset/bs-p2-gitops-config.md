---
"@checkstack/gitops-common": minor
"@checkstack/gitops-backend": minor
---

GitOps provider JSON config (Backstage import, phase P2).

- `@checkstack/gitops-backend`: a provider type may declare config fields beyond the shared columns; they persist in a new JSON `config` column (migration), with any field the type names in `secretFields` encrypted at rest. The sync worker hands the decrypted config to the scraper. Existing providers and stored rows migrate unchanged.
- `@checkstack/gitops-common`: `parseProviderConfig` returns the type-specific extras and secret fields; `listProviders` returns the non-secret config; `DELETION_POLICIES` is exported.
