---
"@checkstack/gitops-backend": minor
---

Adds the manifest validator (same rules as a sync, every issue with path, line and fix), the kind `validate` hook shared with the reconciler, `getKind`/`getKindVariant`/`validateManifest` procedures, public JSON Schemas at `/api/gitops/v1/schemas`, the "Writing GitOps files" AI guidance section and the `validateKindDocs` test helper.
