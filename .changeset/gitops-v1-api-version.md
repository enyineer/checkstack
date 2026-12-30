---
"@checkstack/gitops-common": major
"@checkstack/gitops-backend-api": major
"@checkstack/gitops-backend": major
"@checkstack/gitops-frontend": minor
"@checkstack/common": minor
"@checkstack/backend-api": minor
"@checkstack/catalog-backend": minor
"@checkstack/automation-backend": minor
"@checkstack/healthcheck-backend": minor
"@checkstack/slo-backend": minor
"@checkstack/satellite-backend": minor
"@checkstack/dependency-backend": minor
"@checkstack/anomaly-backend": minor
"@checkstack/backstage-backend": patch
---

GitOps manifests now use `apiVersion: checkstack.dev/v1`, and the part before the `/` is the **namespace** of a kind. Objects are identified by namespace, kind and `metadata.name`, so a plugin's kind can reuse a name such as `System` without colliding with Checkstack's. Every reference names the `apiVersion` of its target.

The former spelling (`checkstack.io/v1`, `checkstack.io/v1alpha1`, or a reference without `apiVersion`) is deprecated. Objects that are already synced keep syncing without a change and show a warning that names each place and what to write. New objects written that way are rejected by the sync, **Validate YAML**, `gitops.validateManifest` and the AI tools. An object that has synced in the current form is held to it.

Existing data is migrated automatically. A kind outside Checkstack's namespace shows its namespace in the UI and has its JSON Schema at `/api/gitops/v1/schemas/<namespace>/<Kind>.json`.

BREAKING CHANGES:
- A reference is `{ apiVersion, kind, name }`; `entityRefSchema` and `extractEntityRefs` require `apiVersion`.
- `entityRefTo(kind)` is now `entityRefTo({ apiVersion?, kind })`.
- `ReconcileContext.resolveEntityRef` requires `apiVersion`; pass the reference's own.
- `CHECKSTACK_API_VERSION` is `checkstack.dev/v1`.
- A third-party plugin cannot register a kind in `checkstack.dev`, `checkstack.io` or a subdomain of them. Use a domain of your own. Its kind names no longer have to differ from Checkstack's.
