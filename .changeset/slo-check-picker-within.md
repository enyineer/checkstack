---
"@checkstack/common": minor
"@checkstack/auth-common": minor
"@checkstack/auth-backend": minor
"@checkstack/auth-frontend": minor
"@checkstack/slo-common": patch
"@checkstack/slo-backend": patch
---

The SLO health check picker offers only the checks assigned to the picked system.

- `field.resource` takes `within: "<sibling field>"`: the picker then lists only the children of the resource picked in that field, through the type's inheritance edge, and nothing until one is picked. `defineForm` rejects a `within` that names an unknown field or the field itself.
- `auth.pickResources` accepts an optional `withinParentIds` input that narrows the caller-scoped result to the children of those parents.
- `ScopedResourcePicker` takes a `withinParentIds` prop.
- `slo.createObjective` and the SLO GitOps kind reject a health check that is not assigned to the objective's system with a clear error. Before, any check id was accepted.
