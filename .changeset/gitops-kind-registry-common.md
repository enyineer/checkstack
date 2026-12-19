---
"@checkstack/gitops-common": minor
---

Kinds document themselves: `docs` and `validate` on kind and extension definitions, `registerKind(definition, pluginMetadata)`, new `getKind`, `getKindVariant` and `validateManifest` procedures (additive `listKinds` output with plugin, docs, schemas and schema path), manifest validation result schemas, the JSON Schema endpoint paths and the shared GitOps overview text. `validateManifest` needs only the default `gitops.kinds.read`, so team-scoped managers can use it.
