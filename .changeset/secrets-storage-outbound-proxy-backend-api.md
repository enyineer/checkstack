---
"@checkstack/outbound-proxy-backend-api": major
---

The pinned-artifact extension point is a plain contract: the registry implementation (`createPinnedArtifactRegistry`, `PinnedArtifactRegistration`) moved to `@checkstack/outbound-proxy-backend`, and the handle uses the platform verbs.

BREAKING CHANGES:
- `registerPinnedArtifacts(provider)` is `register(provider)` and `unregisterPinnedArtifacts({ id })` is `unregister({ id })`.
- `createPinnedArtifactRegistry` and `PinnedArtifactRegistration` are no longer exported from the contract package.
