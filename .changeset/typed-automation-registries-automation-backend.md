---
"@checkstack/automation-backend": major
---

Make the automation registries compile-time safe. Actions, triggers, entity triggers and outcomes are declared with `defineAction`, `defineTrigger`, `defineEntityTrigger` and `defineOutcome`, which infer every type from the schemas and erase it at the registry boundary, so no plugin needs a widening cast any more.

- `defineAction` infers the artifact type from `produces` (an `ArtifactTypeDefinition<T>`): `execute` / `dryRun` may only return an artifact of that type, and an action without `produces` may return none.
- `defineTrigger` infers the payload type from `payloadSchema` and requires the `hook` to emit it; `contextKey`, `evaluateConfig`, `projectPayload` and `setup`'s `fire` are typed from it.
- `defineEntityType({ kind, state })` declares an entity's kind and state schema once. `defineEntity`, `defineEntityTrigger({ entity, toPayload, ... })` and `defineOutcome({ entity, ... })` bind to it, so `when`, `toPayload`, `holds`, `matches`, `anchor` and `heldSince` are typed from the state schema.
- Entity-trigger payloads are built per trigger and validated: the change is parsed against the entity state schema, mapped by the trigger's `toPayload`, and parsed against its `payloadSchema`. A change that fails is logged and skipped instead of starting a run on an undeclared payload.
- A setup-backed trigger's stored config is parsed with its versioned config schema before `setup` sees it; an invalid config is logged and that subscription skipped.
- New helpers: `readConsumedArtifact` (typed, validated read of a consumed artifact), `parseEntityChange`, `entityTriggerPayload` and `entityChangeRegistration`.

Persisted ids (trigger, action, outcome and artifact ids, entity kinds) and payload shapes are unchanged.

BREAKING CHANGES:
- The action, trigger and outcome extension points accept only what `defineAction` / `defineTrigger` / `defineOutcome` return. Wrap each definition in the helper and drop the cast.
- `defineEntityTrigger` requires `entity` and `toPayload`. Pass the entity type from `defineEntityType` and a mapper whose result fits `payloadSchema`.
- Outcomes no longer take `entityKind`; pass `entity` instead.
- `ArtifactTypeRef` is removed. `produces` / `consumes` take `ArtifactTypeDefinition` objects; read consumed artifacts with `readConsumedArtifact`.
- `EntityChangePayloadMapper` now receives the typed `EntityChangeOf<State>`; the change-deriver registry's `toPayload` / `payload()` work with validated `{ ok, payload } | { ok: false, reason }` results.
