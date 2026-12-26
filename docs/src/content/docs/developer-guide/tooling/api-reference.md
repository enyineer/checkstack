---
title: "API reference"
description: "How the in-app API reference is built from procedure metadata, how to document a procedure with meta.docs, and how agents read the same docs."
---

The API reference (Settings, Personal, Developer tools) lists every REST endpoint of this instance with what it does, who may call it, its input and output schema and ready-to-run examples. It is generated from the contracts, so a new procedure appears with no extra work. This page explains where the text comes from and how to write it well.

## One source for every surface

Each procedure declares an optional structured `docs` block in its `meta`. The same resolved text feeds:

- the OpenAPI document at `/api/openapi.json` (operation summary, description, tags, `x-checkstack-docs`),
- the API reference page,
- the JSDoc on the typed SDK (`@checkstack/sdk`), and
- the `api-docs.searchEndpoints`, `api-docs.getEndpoint` and `api-docs.getOverview` read tools that AI agents and MCP clients use.

`resolveProcedureDocs` in `@checkstack/common` merges `meta.docs` with `meta.ai.description` (used as the summary when no `docs` exists) and derives what it can: the effect, the standard error codes, idempotency (reads are idempotent) and side effects.

## Document a procedure

```ts
createIncident: proc({
  userType: "authenticated",
  access: [incidentAccess.incident.manage],
  instanceAccess: { by: "create", teamIdParam: "teamId", idField: "id" },
  ai: { label: "Open incident", effect: "mutate", description: "Open a new incident for one or more systems." },
  docs: {
    summary: "Open a new incident for one or more systems",
    description:
      "Use this when something is broken for users. Followers of the affected systems are notified.",
    sideEffects: ["Notifies followers of the affected systems."],
    notes: ["Resolve it with `resolveIncident` when the impact ends."],
    errors: [{ code: "NOT_FOUND", when: "A listed system does not exist." }],
    idempotent: false,
  },
}),
```

Rules of thumb:

- `summary` is required, one sentence, under 200 characters, in words a developer would search for.
- Say when to use it, what it changes, whether repeating the call is safe, and any pagination or limits.
- Do not repeat access rules: the page derives them from `access`, `instanceAccess` and `accessNote`, including team scoping.
- Use `{{tool:<plugin>.<name>}}` placeholders to name other procedures; they render as the right name per surface.

> [!IMPORTANT]
> `bun run check:api-docs` fails CI when a procedure has no summary. Add `docs` (or an `ai.description`) to every new procedure.

## Conventions integrators can rely on

Three behaviors are the same on every procedure, so a client can be written once.

- **A missing record is `null`, never an empty body.** Single-record reads (`catalog.getSystem`, `healthcheck.getConfiguration`, `healthcheck.getRunById`) answer an explicit `null` when nothing matches or the caller may not read it (the two are indistinguishable on purpose, so ids do not leak existence). `scripts/getter-explicit-null.test.ts` fails when a `get*` or `find*` procedure declares an optional or void output.
- **A partial update treats `null` as "clear" and an omitted field as "leave unchanged".** A field the contract declares `.nullable().optional()` (for example `catalog.updateSystem` `description` and `metadata`) really is cleared by `null`. Handlers use `resolvePatchField` from `@checkstack/backend-api`; `scripts/update-null-coercion.test.ts` fails on a handler that collapses the input `null` into `undefined`.
- **Deletes are idempotent.** `catalog.deleteSystem`, `healthcheck.deleteConfiguration` and `healthcheck.disassociateSystem` succeed when the target is already gone, so a success does not prove it existed. Read first when you need to know:

```ts
const system = await client.catalog.getSystem({ systemId });
if (system === null) throw new Error("system already gone");
await client.catalog.deleteSystem({ id: systemId });
```

## Access and the "My access" filter

The reference shows each endpoint's global rules and its team scoping (object grants, create grants, parent scope). The "Only what I can call" filter and the per-endpoint verdict use the same data the access gates use, so a team-scoped manager sees an endpoint as callable when they can call it on some object, not only when they hold the global rule. The pure verdict function is `endpointAvailability` in `@checkstack/api-docs-common`.

## Try it

Reads are sent on click with your signed-in session. Writes and destructive calls always ask for confirmation first and name their side effects. No application key is used or displayed. Endpoints that are browser-only, backend-only or outside your access cannot be tried.

## Read tools for agents

| Tool | Use |
|------|-----|
| `api-docs.getOverview` | Authentication, versioning, errors, pagination and the plugin list |
| `api-docs.searchEndpoints` | Find endpoints by name or description, filter by plugin or effect |
| `api-docs.getEndpoint` | Full detail with schemas, access, curl/fetch/SDK examples |

A guidance section (`building-integrations`) explains the discover, read, call chain. See [MCP server](/checkstack/developer-guide/ai/mcp-server/).

## Checks

```bash
bun run check:api-docs
bun run test core/common/src/procedure-docs.test.ts
```
