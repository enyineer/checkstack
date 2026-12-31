---
"@checkstack/gitops-common": major
"@checkstack/gitops-backend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/dependency-backend": patch
"@checkstack/slo-backend": patch
---

GitOps kind definitions are typed honestly.

- `EntityKindDefinition<TSpec>` types `TSpec` as the INPUT of `specSchema` (`z.ZodType<unknown, TSpec>`): `reconcile` gets the spec as authored, once the registry checked it against the schema, and a kind parses it when it needs defaults. The registry erases kinds and extensions through one helper each instead of casts.
- An extension's `reconcile` now gets its namespace value PARSED with its `specSchema`, so schema defaults apply (the reconciler used to pass `System.dependencies` entries without their `impactType` and `transitive` defaults).
- `validate` hooks get the unvalidated spec (`EntityEnvelope` / `extensionSpec: unknown`), because the manifest validator also runs them on specs the schema rejected. `readLenient`, `readLenientRecord` and `readLenientArray` narrow it. The Healthcheck and dependency hooks use them; a malformed entry no longer crashes the dependency check.
- The `SLO` kind parses its spec before writing, so partial `burnRateThresholds` get their defaults instead of reaching the service half-filled.

BREAKING CHANGES:
- `EntityKindDefinition.specSchema` is `z.ZodType<unknown, TSpec>`, with `TSpec` the authored (input) shape. Type a definition as `EntityKindDefinition<z.input<typeof schema>>` and parse the spec in `reconcile` when you need defaults.
- `validate` receives `entity: EntityEnvelope` (kinds) and `extensionSpec: unknown` (extensions). Narrow what you read.
