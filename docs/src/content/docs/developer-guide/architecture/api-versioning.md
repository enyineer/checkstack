---
title: "API versioning and stability"
description: "What Checkstack 1.0 keeps stable, how plugin contract versions are served on /api and /rest, how to deprecate, and how to add a v2 next to v1."
---

Checkstack 1.0 is a stability commitment. This page defines what is stable, what counts as a breaking change, how a procedure is deprecated, and how a plugin ships a new contract version without breaking existing clients.

## What is stable in 1.0

Everything below follows semantic versioning. A breaking change to any of it needs a new contract version (for RPC contracts) or a major bump of the owning package (for everything else).

| Surface | What is covered |
|---------|-----------------|
| RPC contracts | Procedure names, kind (query or mutation), input and output schemas, access requirements of every plugin contract, served at `/api/<pluginId>/v<N>/...` and `/rest/<pluginId>/v<N>/...` |
| `*-common` exports | Everything exported from a plugin's `*-common` package: schemas, types, `*Api` client definitions, access rules, route specs |
| Extension points | The shape of every `createExtensionPoint` contract and the registration functions on it |
| Slots | Slot ids and the context type each slot passes to its fillers |
| Routes | Route paths and ids, including the legacy-path aliases |
| GitOps kinds | The `kind` names and the manifest schema of every GitOps resource kind |
| SDK | The generated `@checkstack/sdk` client and the script-authoring helpers |

Not covered: internal packages that are not exported, database schemas (migrations are forward-only and managed for you), log output, and UI layout.

## What counts as breaking

Within one contract version, these changes are breaking:

- Removing or renaming a procedure.
- Changing a procedure between query and mutation.
- Making an input stricter: a new required field, a narrower type, fewer allowed enum values, a tighter bound.
- Making an output weaker: removing a field, making a required field optional, changing a field's type.
- Requiring an access rule the procedure did not require before.

These are additive and allowed: a new procedure, a new optional input field, a new output field, a wider input enum, or a `deprecated` marker. Clients must ignore unknown output fields and tolerate unknown enum values in responses.

The `check:api-stability` guard enforces the contract part of this list automatically (see below).

## Contract versions and URLs

Every plugin contract carries its own integer version, default `1`. A version is served at:

| Wire format | Versioned path | Permanent alias for v1 |
|-------------|----------------|------------------------|
| oRPC RPC | `/api/<pluginId>/v<N>/<procedure>` | `/api/<pluginId>/<procedure>` |
| REST / OpenAPI | `/rest/<pluginId>/v<N>/<procedure>` | `/rest/<pluginId>/<procedure>` |

The unversioned paths are a **permanent alias of v1**. They are also what clients written for Checkstack 0.x call, so they answer the way 0.x did: a renamed procedure, a renamed input field and a response field that is gone are translated (see [Keeping 0.x clients working](#keeping-0x-clients-working)). The versioned paths never translate. Every pre-1.0 URL, script and integration keeps working and will keep working. An unknown version returns a `404` with a body that lists the versions the plugin does serve:

```json
{
  "error": "Plugin 'catalog' does not serve API version v9. Available versions: v1, v2.",
  "code": "UNKNOWN_API_VERSION"
}
```

### Keeping 0.x clients working

A plugin that existed before 1.0 lists its translations in `src/legacy-api.ts` and passes them with its router. Each one serves a 0.x procedure by calling current procedures as the same caller, so authorization is never bypassed:

```ts
import { legacyGone, legacyInputFields, legacyRename, type LegacyApi } from "@checkstack/backend-api";

export const legacyApi: LegacyApi = {
  getSystems: legacyRename({ to: "listSystems" }),
  disassociateSystem: legacyInputFields({
    to: "disassociateSystem",
    fields: { configId: "configurationId" },
  }),
  createView: legacyGone({ message: "Saved views were removed. Link to a filtered page instead." }),
};

rpc.registerRouter({ router, contract, legacyApi });
```

`scripts/legacy-api-coverage.test.ts` compares the recorded 0.149.0 contracts with the current ones and fails when a difference has no translation. A plugin that is new in 1.0 needs none: from 1.0 on, a breaking change is a new contract version.

Other entry points follow the same scheme:

| Entry point | Behavior |
|-------------|-----------|
| OpenAPI | `/api/openapi.json` is one document containing every registered version. Paths carry the version segment (`/rest/<plugin>/v<N>/...`), v1 operation ids stay `<plugin>.<procedure>`, later versions are `<plugin>.v<N>.<procedure>`, and deprecated procedures get `deprecated: true` |
| API reference | The in-app reference and the `api-docs.*` read tools list every version with its path and describe each procedure from its `meta.docs` |
| Frontend client | The shared client addresses each plugin at the version its `*Api` definition was built against |
| Backend `rpcClient.forPlugin` | Calls `/api/<pluginId>/v<N>` for the version of the definition you pass |
| SDK | `createCheckstackClient` calls `/rest/<pluginId>/v<N>` per plugin |
| AI chat and MCP | Tools call the plugin's current (highest) version |
| API docs page | Lists every version with a version badge and a deprecated badge |
| Public status page hosts | The allow-list is written as `/api/<pluginId>/<procedure>` and matches every version. `/rest` stays blocked entirely |
| Auth and OAuth callbacks | Plugin HTTP handlers (for example `/api/auth/...`) are not contract procedures and are never versioned, so redirect URIs registered with providers keep working |
| WebSockets (`/api/signals/ws`, `/api/ws/...`) | Not contract procedures and not versioned |

## Deprecating a procedure

Deprecate before you remove. Mark the procedure in its contract:

```ts
export const catalogContract = {
  listSystemsLegacy: proc({
    userType: "public",
    access: [catalogAccess.system.read],
    deprecated: {
      since: "1.4.0",
      removeIn: "v2",
      use: "catalog.listSystems",
    },
    // ... instanceAccess, docs, ai
  }).output(z.array(SystemSchema)),
};
```

The marker is surfaced everywhere with no extra work:

- OpenAPI gets `deprecated: true` and a description note.
- The generated SDK client type gets JSDoc `@deprecated`.
- The API docs page shows a deprecated badge and strikes through the path.
- The AI tool description starts with `DEPRECATED` and names the replacement, so agents avoid it.

Rules:

1. A deprecated procedure stays for **at least one minor release** after the release named in `since`.
2. Removal happens only in the **next contract version** (or the next major version of a non-contract package), never inside the version that shipped it.
3. Add a changeset that names the replacement.
4. `bun run check:api-stability` fails if any procedure of a v1 contract is marked deprecated while the platform release is below 1.1.0, so 1.0.0 ships with no deprecated procedure. From 1.1.0 on, deprecating a v1 procedure is the normal policy above.

## Adding v2 next to v1

A plugin moves to v2 independently of every other plugin.

1. Keep the v1 contract and router as they are. v1 is frozen: the stability check fails any breaking edit to it.
2. Create the v2 contract (a copy with your breaking changes) and export a second client definition with an explicit version:

```ts
// plugins/foo-common/src/rpc-contract.ts
export const FooApi = createClientDefinition({ plugin: pluginMetadata, contract: fooContract });
export const FooApiV2 = createClientDefinition({
  plugin: pluginMetadata,
  contract: fooContractV2,
  version: 2,
});
```

3. Register one router per version in the backend:

```ts
env.registerInit({
  deps: { rpc: coreServices.rpc },
  init: async ({ rpc }) => {
    rpc.registerRouter({ router: createFooRouter(), contract: fooContract, version: 1 });
    rpc.registerRouter({ router: createFooRouterV2(), contract: fooContractV2, version: 2 });
  },
});
```

That is all. `/api/foo/v2/...` and `/rest/foo/v2/...` are served, the OpenAPI document lists both versions, the SDK and API docs pick up v2, and `bun run generate:api-snapshots` writes `api-snapshots/foo.v2.json`. The unversioned alias keeps pointing at v1.

To make v2 the plugin's current version, set `apiVersion: 2` on the plugin metadata. `createClientDefinition` calls without an explicit `version`, the AI tools and the shared frontend client then use v2, while v1 stays reachable until you retire it. Pass `{ version: 1 }` to the v1 definition at that point so it keeps addressing `/api/foo/v1`.

```ts
export const pluginMetadata = definePluginMetadata({
  pluginId: "foo",
  title: "Foo",
  apiVersion: 2,
});
```

When the deprecation window is over, stop registering the v1 router. The v1 snapshot stays in `api-snapshots/` as history; the check accepts a missing version only when a higher version exists.

## The stability check

`bun run check:api-stability` compares every live contract version with the committed snapshot in `api-snapshots/<plugin>.v<N>.json` (procedure names, operation type, input and output JSON Schema, deprecation). CI runs it with `--base origin/main`, so a pull request cannot hide a removal by editing its own snapshot.

| Situation | Result |
|-----------|--------|
| Procedure removed or incompatible schema change inside an existing version | Fails and lists every change |
| Additive change | Fails with "snapshot out of date"; run `bun run generate:api-snapshots` and commit |
| New version | New snapshot file, existing versions stay verified |
| Old version retired and a higher version exists | Passes |

```bash
# After an additive contract change
bun run generate:api-snapshots

# Verify (what CI runs)
bun run check:api-stability -- --base origin/main
```

## Libraries in the plugin API

A plugin sees Checkstack's own types, not those of the libraries behind them, so a new major version of a library does not break it. `scripts/third-party-types.test.ts` follows every public export of every plugin-facing package and fails when one names a type of a library that is not on its short list. These libraries are part of the contract on purpose, and a new major of one of them is a breaking change of the packages that name it:

| Library | Why a plugin sees it |
|---------|----------------------|
| `react` | A frontend plugin is made of React components. |
| `zod` | Every config, input and output is a zod schema you write. |
| `@orpc/*` | A contract is an oRPC contract; you write `proc(...)` and implement it. |
| `drizzle-orm` | Your plugin's own tables are drizzle tables, and `coreServices.database` is a drizzle database. |
| Node.js types | Sockets and buffers of the runtime itself. |

Test helpers (`@checkstack/test-utils-*`) also return what Testing Library, Playwright, `bun:test` and `pg` return, and the Vite helpers of `@checkstack/frontend-api/federation` return a Vite config. The API report records a type that such a helper passes on by its name only, so a new release of the library does not count as a change of Checkstack's API. An entry point named `/host` is shared between the platform's own packages only and carries no promise.

For example, a read takes `keepPrevious: true`, not an option of the query library:

```ts
const history = client.getHistory.useGatedQuery({ id }, { keepPrevious: true });
```

## Changesets after 1.0

A breaking change to a package that is not a versioned contract is a **major** bump of that package, with a `BREAKING CHANGES:` list in the changeset. See `.claude/rules/changesets.md` in the repository for the exact format.

## The plugin API report and `checkstack.apiVersion`

Contracts that are not RPC (slots, extension points, `define*` helpers, schemas, `*-common` exports) are guarded by a declaration-level API report. `bun run generate:api-report` writes `api-report/<package>.api.md`: one normalized declaration per exported name of `@checkstack/frontend-api`, `@checkstack/backend-api`, `@checkstack/common`, `@checkstack/ui` and every `*-common` and `*-backend-api` package (interfaces and type aliases as written, function signatures with their inferred return type, the type of every const, class members without bodies). The export snapshots record names; the report records the shape, so a changed slot context or a new required option shows up in the diff.

```bash
bun run generate:api-report        # write the reports
bun run generate:api-report:check  # fail when a committed report is stale (CI)
bun run check:api-report           # compare the sources against the reports on origin/main
```

The base compare reads the reports committed at the base ref and compares them with the reports generated from the current sources, so a pull request cannot hide a break by editing a report. A removed entry point, a removed export or a changed declaration is a finding; a new export is not. A changed declaration can still be additive (a new optional field): a maintainer reviews each one.

> [!NOTE]
> The base compare is advisory until 1.0 is tagged: it prints the findings and exits 0. To enforce it, pass `--enforce` (or set `API_REPORT_ENFORCE=1`) in the `Plugin API base compare` step of `.github/workflows/pr-checks.yml`. From then on a removed or changed plugin-facing export fails the pull request.

A plugin states which plugin API generation it was built against with `"checkstack": { "apiVersion": 1 }` in its `package.json`. The host serves version 1 for the whole 1.x line (within a major the surface is additive only) and refuses to install a plugin that declares a newer one, with the version in the message. `checkstack.engines` stays the release-range check; `apiVersion` is the explicit statement of the surface generation. `checkstack-scripts doctor` flags a third-party package that omits it, a malformed value and an unknown field in the `checkstack` block.

The extension ids that plugin code carries are also snapshotted: slot ids, field kinds, options resolvers, message keys and the `x-*` hint names of `ConfigMeta` (`scripts/fixtures/frontend-contract-ids.json`). Removing or renaming one fails `bun run test`.

