---
"@checkstack/gitops-common": minor
"@checkstack/gitops-backend": minor
"@checkstack/gitops-frontend": minor
"@checkstack/backend-api": minor
---

GitOps repository provider types are a registry. GitHub and GitLab are built in, and a plugin can add a provider type through `gitopsProviderTypeExtensionPoint`. Each type brings its own config form, served by the new `listProviderTypes` procedure. The provider editor renders that form:

- the sync interval is a duration field (at least 1 minute);
- the access token is a write-only secret you can keep, replace or clear;
- errors show inline on their field.

`createProvider` and `updateProvider` take `{ type, config }` and `{ id, config }`. The config is validated against the type's form (also in the AI dry run), and an update replaces the whole config, so a cleared optional field is actually cleared. `listProviders` reports `hasAuthToken`.

The provider `type` column becomes text through a forward-only migration; stored values are unchanged.

`gitops-common` adds `toGitOpsSpec`, which derives a GitOps kind's spec schema from the form that also drives the editor and the contract. `backend-api` adds `configValidationError`, a `BAD_REQUEST` error whose issues the frontend maps onto form fields.
