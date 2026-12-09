# API stability: contract versions, snapshots, deprecation

From 1.0 the RPC contracts, `*-common` exports, extension points, slots, routes,
GitOps kinds and the SDK are stable. Full policy:
`docs/src/content/docs/developer-guide/architecture/api-versioning.md`.

## Rules

1. **Each plugin contract has its own version** (default 1), declared once as
   `apiVersion` on the plugin metadata or as `{ version }` on a second
   `createClientDefinition` / `rpc.registerRouter`. Served at
   `/api/<plugin>/v<N>/...` and `/rest/<plugin>/v<N>/...`; the unversioned paths
   are a PERMANENT alias of v1. Never hand-wire a version anywhere else: the
   routers, OpenAPI, SDK, api-docs, AI tools and snapshots derive it.
2. **A released contract version is frozen.** Do not remove a procedure, change
   query/mutation, add a required input field, narrow an input, or drop/loosen
   an output field inside an existing version. Ship the new shape as a new
   version registered next to the old one.
3. **Deprecate before removing.** Set `deprecated: { since, removeIn?, use? }` on
   the procedure `meta`. It stays at least one minor release and is removed only
   in the next contract version.
4. **Snapshots** live in `api-snapshots/<plugin>.v<N>.json`. After ANY contract
   change run `bun run generate:api-snapshots` and commit the result. It refuses
   breaking changes; fix the change, do not pass `--accept-breaking`.
5. **`bun run check:api-stability`** (CI runs it with `--base origin/main`) fails
   on a breaking change or a stale snapshot.
6. Plugin HTTP handlers (`registerHttpHandler`: OAuth callbacks, better-auth) and
   WebSockets are not contract procedures and are never versioned. Keep those
   paths stable; they are registered with external providers.

## Checks

- `bun run check:api-stability` and `bun run generate:api-snapshots`
- `bun run generate:sdk:check` (the SDK follows the contract version and deprecations)
- `bun run test scripts/check-api-stability.logic.test.ts`
