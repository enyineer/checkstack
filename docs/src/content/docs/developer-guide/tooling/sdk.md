---
title: "Checkstack SDK"
description: "How the auto-generated, version-pinned @checkstack/sdk package is built, published, and injected into the script editor."
---

`@checkstack/sdk` is the auto-generated, version-pinned TypeScript SDK for
Checkstack. It covers two distinct use cases:

- **Script authoring** - `defineHealthCheck` and `defineIntegration` helpers
  for inline scripts written in the in-app editor or in an external IDE.
- **API client** - a fully-typed `createCheckstackClient` factory for external
  tooling and automation that calls the Checkstack REST surface. Every
  procedure carries JSDoc (summary and side effects) generated from its
  `meta.docs`, so editor hovers match the [API reference](/checkstack/developer-guide/tooling/api-reference/).

The package is generated from the platform's source-of-truth contracts, so its
types always match the running backend.

## How the SDK is generated

The SDK is emitted by `scripts/generate-sdk.ts`. It reads three inputs:

1. **Every per-plugin `*Api` contract definition** - the `ClientDefinition`
   each `@checkstack/*-common` package exports (e.g. `HealthCheckApi` from
   `@checkstack/healthcheck-common`), discovered the same way the API
   stability snapshots are, so a new plugin needs no edit to the generator. A
   plugin that serves several versions is built against its highest one.
   `InferClient<typeof XApi>` is applied per plugin to build the
   `CheckstackClient` interface, and the `*-common` packages become the SDK's
   dependencies.
2. **The script-context helper type builders** - the generic
   `HealthCheckScriptContext` and `IntegrationScriptContext` types from
   `core/ui/src/components/CodeEditor/scriptContext.ts`.
3. **The current release version** - read from `core/release/package.json`.

The generator emits all files under `core/sdk/`, and you commit them. The
important ones:

| File | Purpose |
|---|---|
| `src/client.ts` | Typed `CheckstackClient` interface + `createCheckstackClient` runtime factory |
| `src/contracts.ts` | Re-exports every `*Api` `ClientDefinition` object |
| `src/healthcheck.ts` | `defineHealthCheck` runtime + `HealthCheckScriptContext` and `HealthCheckScriptResult` types |
| `src/integration.ts` | `defineIntegration` runtime + `IntegrationScriptContext` and `IntegrationScriptResult` types |
| `generated/index.d.ts` | Root subpath declaration (for `exports."."`) |
| `generated/healthcheck.d.ts` | `./healthcheck` subpath declaration |
| `generated/integration.d.ts` | `./integration` subpath declaration |
| `generated/editor-bundle.d.ts` | Combined ambient `.d.ts` served to Monaco only |

Run the generator manually whenever you change a `*-common` contract or the
script-context helper builders:

```bash
bun run generate:sdk
```

A `--check` mode is used in CI to detect drift:

```bash
bun run generate:sdk:check
```

This regenerates to a temp buffer, diffs against the committed files, and exits
non-zero if they differ. A contract change without a regenerated SDK will fail
CI.

> [!IMPORTANT]
> Never add `@checkstack/sdk` to a changeset. The SDK version is stamped
> from `@checkstack/release` by `generate-sdk.ts` - a changeset bump would
> fight the stamp. See [Changesets](/checkstack/developer-guide/tooling/changesets/)
> for details.

## Versioning - SDK version equals the release version

The SDK version is always identical to the platform release version tracked by
`@checkstack/release` (the version baked into each Docker image). The stamp
happens during the release flow:

```text
inject-release.ts  →  changeset version  →  generate-sdk.ts
```

`generate-sdk.ts` runs after `changeset version` so it reads the just-bumped
`@checkstack/release` version and writes it into `core/sdk/package.json`.
`publish-packages.ts` then discovers `core/sdk/` automatically (it scans
`core/` and `plugins/`) and publishes when the stamped version is ahead of npm.

This means you install exactly the version that matches your running platform:

```bash
npm install @checkstack/sdk@0.93.0
```

where `0.93.0` is the release version shown in the platform footer or returned
by the health endpoint.

## Subpath exports

You use three subpaths, each with its own per-subpath `.d.ts` for
correct `node16`/`nodenext`/`bundler` module resolution:

| Subpath | Contents |
|---|---|
| `@checkstack/sdk` | `createCheckstackClient`, `CheckstackClient`, all `*Api` contract re-exports, `InferClient` |
| `@checkstack/sdk/healthcheck` | `defineHealthCheck`, `HealthCheckScriptContext`, `HealthCheckScriptResult` |
| `@checkstack/sdk/integration` | `defineIntegration`, `IntegrationScriptContext`, `IntegrationScriptResult` |

### The umbrella client

```ts
import { createCheckstackClient } from "@checkstack/sdk";

const client = createCheckstackClient({
  baseUrl: "https://your-host/rest",
  // An API key of an application, or a personal access token.
  headers: { Authorization: `Bearer ${process.env.CHECKSTACK_TOKEN}` },
});

// Fully typed - each key is InferClient<typeof XApi>.
const { systems } = await client.catalog.listSystems({});
const { items: incidents } = await client.incident.listIncidents({ status: "investigating" });
```

The client mirrors the backend's REST surface - one entry per plugin id, each
addressed at the versioned path `/rest/:pluginId/v<N>/*` of the contract
version the SDK was built against (see
[API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/)).
A procedure marked `deprecated` in its contract carries JSDoc `@deprecated`
on the client. Types come from the per-plugin contracts through
`InferClient`, so the compiler validates every call.

### Health-check scripts

```ts
import { loadavg } from "node:os";
import { defineHealthCheck } from "@checkstack/sdk/healthcheck";

const load = loadavg()[0];
export default defineHealthCheck({
  success: load < 0.60,
  message: `1m load average is ${load.toFixed(2)}`,
  value: load,
});
```

`defineHealthCheck` is a runtime identity function - it returns its argument
unchanged. Its only job is to assert at the type level that `export default`
matches `HealthCheckScriptResult`, so type errors surface before the script
runs. The function form is also supported:

```ts
import { defineHealthCheck } from "@checkstack/sdk/healthcheck";

export default defineHealthCheck(async (context) => {
  return {
    success: true,
    message: `Checked ${context.system.name} every ${context.check.intervalSeconds}s`,
  };
});
```

> [!NOTE]
> Once a script contains any `import` or `export`, the runner treats it as a
> real ES module and a top-level `return` is illegal (it throws
> `Top-level return cannot be used inside an ECMAScript module`). Finish with
> `export default`, not `return`. See
> [Script health checks - script styles](/checkstack/user-guide/reference/script-health-checks/#script-styles-legacy-return-vs-esm-export-default)
> for the full rule.

### Integration scripts

```ts
import { defineIntegration } from "@checkstack/sdk/integration";

export default defineIntegration(async (context) => {
  const response = await fetch("https://tickets.example.com/api/tickets", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      title: `${context.trigger.event}: ${context.trigger.payload.title}`,
    }),
  });
  const ticket: { id: string } = await response.json();
  return { id: ticket.id };
});
```

An automation runs this script in its "Run script" step. `context` is the run:
`trigger` (`id`, `event`, `actor`, `payload`), `artifacts` of earlier steps,
`var`, `repeat` inside a repeat block, and `automation` (`runId`,
`automationId`, `contextKey`).

`defineIntegration` follows the same pattern - identity runtime, type-narrowing
purpose. The return value is optional; returning nothing is valid for fire-and-
forget integrations.

## Using the SDK from an external IDE

Install the SDK at the version matching your running platform:

```bash
# npm
npm install @checkstack/sdk@0.93.0

# bun
bun add @checkstack/sdk@0.93.0
```

> [!NOTE]
> The packages ship TypeScript source. Run a program that uses the client with
> Bun, or bundle it first: Node does not load TypeScript from `node_modules`.

Your `tsconfig.json` should use `"moduleResolution": "node16"` (or `"bundler"`)
so the `exports` map is respected and each subpath resolves to its own `.d.ts`:

```json
{
  "compilerOptions": {
    "module": "node16",
    "moduleResolution": "node16",
    "target": "es2022"
  }
}
```

Scripts authored against `@checkstack/sdk/healthcheck` or
`@checkstack/sdk/integration` in an external IDE behave identically when pasted
into the in-app editor. The in-app runner rewrites the subpath import to its
temp identity-function module at execution time, so the helper behavior is
exactly the same.

## Editor type injection

The in-app Monaco editor automatically injects the SDK types for the running
release. No install is needed inside the editor.

The injection works through a version-keyed, HTTP-cacheable route:

```text
GET /api/script-packages/sdk-types/:releaseVersion
```

The backend handler lives in `@checkstack/script-packages-backend` and serves
the committed `generated/editor-bundle.d.ts` with
`Cache-Control: private, max-age=1y, immutable`. The key changes on every
deployment upgrade, so the editor always loads the types that match the running
backend and never serves a stale snapshot.

The frontend `useSdkTypeInjection` hook fetches the bundle once per session and
mounts it into Monaco via `addExtraLib` under
`file:///node_modules/@checkstack/sdk/...`. A version change triggers a reset so
a live upgrade refreshes the injected libs.

The editor bundle declares only the subpath module names
(`@checkstack/sdk/healthcheck`, `@checkstack/sdk/integration`, and the root
`@checkstack/sdk`).

## Importing the script helpers

Scripts import the helpers from the `@checkstack/sdk` subpaths:

```ts
import { defineHealthCheck } from "@checkstack/sdk/healthcheck";
import { defineIntegration } from "@checkstack/sdk/integration";
```

> [!NOTE]
> In-app scripts can also use the global helper form (`export default
> defineHealthCheck({ ... })` with no import statement). The editor declares
> `defineHealthCheck` and `defineIntegration` as globals, so both forms type-check.

## CI guard - SDK drift detection

`generate:sdk:check` runs in CI alongside typecheck and lint. It fails when:

- The generated SDK files differ from the committed copies (a contract changed
  without a regenerated SDK).
- A served contract is missing from the client (`scripts/generate-sdk.test.ts`
  compares the client keys with `api-snapshots/`).
- A pending changeset names `@checkstack/sdk` directly (which would fight the
  version stamp).
- The generated SDK surface changed but no pending changeset exists for any
  platform package (guards against an SDK that is never republished).

When `generate:sdk:check` fails, run `bun run generate:sdk` locally, commit the
updated `core/sdk/` files, and ensure at least one changeset covers the
underlying contract change.

## See also

- [Script health checks](/checkstack/user-guide/reference/script-health-checks/) - user-guide reference for inline scripts
- [Changesets](/checkstack/developer-guide/tooling/changesets/) - release and versioning workflow
- [`core/sdk/`](https://github.com/enyineer/checkstack/tree/main/core/sdk) - generated SDK source
- [`scripts/generate-sdk.ts`](https://github.com/enyineer/checkstack/tree/main/scripts/generate-sdk.ts) - codegen script
