---
"@checkstack/gitops-common": minor
"@checkstack/gitops-backend": minor
---

GitOps provider preview, runtime config and a post-sync hook (phase P2b).

- A provider type may declare a `preview` dry run; the new `gitops.previewProviderSync` procedure runs it with the same runtime config (and decrypted secrets) a real sync uses and returns a readable plan. A type without a preview reports `supported: false`.
- `gitops.getProviderRuntimeConfig` (service) returns a provider's runtime config with secrets, so a provider's own post-sync work never needs a secret to leave the plugin.
- `sourceUrl` now also receives the provider's `target` and non-secret JSON config, so a type whose host is not derivable from the repository (a Backstage catalog) can build the deep link from its configured base URL.
- The new `gitops.sync.providerCompleted` hook fires after a successful sync so a provider can run post-sync work once per provider.
