# Type safety: let the compiler catch schema and shape mismatches

When one value's shape is declared by a schema or a definition object, the code
that produces or consumes that value must be TYPED FROM that declaration, so a
mismatch is a compile error, not a runtime surprise. A runtime check is the
second line of defence (for data the compiler cannot see), never the only one.

The bug that made this a rule: an automation action declared
`produces: maintenanceArtifactType` (one window) but returned
`{ systemId, closedMaintenanceIds }`. It compiled because `produces` was typed
as a bare `{ id }`, the action's result type was a separate hand-written
generic, and every action was then cast to `ActionDefinition<unknown, unknown>`.

## Rules

1. **One source of truth per shape.** If a definition carries a zod schema
   (artifact types, trigger payloads, action/trigger config, settings, RPC
   contracts, GitOps kinds, extension-point payloads), the TypeScript type of
   every producer and consumer is INFERRED from it (`z.infer`, a generic
   carried by the definition object). Never write the same shape a second time
   as a separate generic or interface that the compiler does not compare.
2. **References keep their type.** A reference to a typed definition (e.g.
   `produces: someArtifactType`) is typed as the definition with its generic
   (`ArtifactTypeDefinition<T>`), not as an erased `{ id }` or a string.
3. **Erase only at the registry boundary, through a helper.** Use a
   `defineX(...)` helper that checks the definition with full generics and
   returns the erased form the registry stores. Never cast a definition to
   `X<unknown, unknown>` (or `as never` / `as any`-style casts) to fit it into a
   list; a cast silences exactly the mismatch the compiler should report.
4. **No `as` on data with a known schema.** Parse it (`schema.parse` /
   `safeParse`) or type it from the schema. `as` is acceptable only for a
   genuinely unknowable external value right before it is validated.
5. **Keep the runtime check where data is dynamic.** Script output, AI output,
   external API responses, stored JSON and anything from another process are
   still validated at runtime against the same schema.
6. **Prove the compile error.** When you introduce such typing, add a type-level
   test (`// @ts-expect-error` in a `*.test.ts` or a `expectTypeOf` assertion)
   showing that the wrong shape no longer compiles.

## Checks

- `bun run typecheck` (the type-level tests run there).
- Review smell test: "Is this shape written down twice? Is there a cast to an
  erased generic?" If yes, derive it instead.
