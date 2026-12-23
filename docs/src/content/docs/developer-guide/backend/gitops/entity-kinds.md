---
title: "GitOps Entity Kinds"
description: "This guide explains how plugin developers register entity kinds and kind extensions for the GitOps reconciliation system."
---

This guide explains how plugin developers register entity kinds and kind extensions for the GitOps reconciliation system.

> [!NOTE]
> Looking for the list of kinds Checkstack ships out of the box and the YAML schemas an operator can use? See [GitOps kind reference](/checkstack/user-guide/reference/gitops-kinds/).

## Overview

The GitOps system lets teams define Checkstack resources (systems, health checks, etc.) as YAML files in Git repositories. Each resource is described by an **entity kind** that defines:

- A **spec schema** (Zod) for validating the YAML descriptor
- A **reconcile** function that creates or updates the resource
- An optional **delete** function for cleanup

Plugins can also **extend** existing kinds by adding namespaced spec fields (e.g., the healthcheck plugin extends `System` with health check assignments).

```text
┌─────────────────────────────────────────────────────────────┐
│                     YAML Descriptor                         │
│                                                             │
│  apiVersion: checkstack.io/v1                         │
│  kind: System                                               │
│  metadata:                                                  │
│    name: payment-api                                        │
│  spec:                                                      │
│    description: Payment processing API                      │
│    healthcheck:               ← extension namespace         │
│      - ref:                                                 │
│          kind: Healthcheck                                  │
│          name: payment-db-check                             │
└────────────────────────┬────────────────────────────────────┘
                         │
          ┌──────────────┼──────────────┐
          ▼              ▼              ▼
   ┌────────────┐ ┌────────────┐ ┌────────────┐
   │  Validate  │ │   Sort     │ │ Reconcile  │
   │  envelope  │ │  by deps   │ │  in order  │
   │  + spec    │ │ (topo)     │ │            │
   └────────────┘ └────────────┘ └────────────┘
```

## Descriptor Format

All YAML descriptors follow the Kubernetes-inspired envelope format:

```yaml
apiVersion: checkstack.io/v1    # Required. Must match a registered kind.
kind: System                           # Required. The entity kind name.
metadata:                              # Required. Common fields.
  name: my-system                      # Required. URL-safe identifier (lowercase, hyphens).
  title: My System                     # Optional. Human-readable display name.
  description: A brief description     # Optional.
  labels:                              # Optional. Key-value pairs for filtering.
    team: platform
  tags:                                # Optional. String tags.
    - production
spec:                                  # Kind-specific configuration.
  # ... fields defined by the kind's specSchema
```

## Registering a Kind

Register kinds from your plugin's `init`, on the extension point handle `env.getExtensionPoint(entityKindExtensionPoint)` returns (`register()` only declares; the loader rejects `getExtensionPoint` there). Registration is buffered behind the extension point, so load order does not matter. Pass the services the callbacks reconcile through as lazy accessors, since they run long after `init` returns.

```typescript
// my-plugin-backend/src/index.ts
import { createBackendPlugin, coreServices } from "@checkstack/backend-api";
import { entityKindExtensionPoint } from "@checkstack/gitops-backend-api";
import { CHECKSTACK_API_VERSION } from "@checkstack/gitops-common";
import { z } from "zod";

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerInit({
      deps: { database: coreServices.database },
      init: async ({ database }) => {
        const items = new ItemService(database);

        env.getExtensionPoint(entityKindExtensionPoint).register({
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "Item",
          label: "Item",
          specSchema: z.object({
            // Define the fields that appear under `spec:` in the YAML
          }),

          reconcile: async ({ entity, existingEntityId, context }) => {
            // `entity.spec` has passed `specSchema` and is typed as the
            // schema's INPUT (as authored, defaults not applied).
            // `existingEntityId` is set when updating an existing resource.
            // Must return { entityId: string }, the plugin-specific ID.
            const id = existingEntityId ?? (await items.create(entity)).id;
            return { entityId: id };
          },

          // Optional, but `delete` and `deleteProcedure` come together.
          // `deleteProcedure` is the API procedure that deletes the same object.
          deleteProcedure: itemsContract.deleteItem,
          delete: async ({ entityId }) => {
            // Called when the entity is removed from Git.
            if (entityId) await items.remove(entityId);
          },
        });
      },
    });
  },
});
```

### Write through the domain service, never the tables

A kind's `reconcile` and `delete` must call the SAME service function the plugin's RPC router calls for that write, not insert, update or delete rows itself. The router's write does more than the row: entity tombstones that other plugins clean up from, automation triggers, notification resources, cache invalidation, recomputes, realtime broadcasts and validation. A GitOps write that skips them leaves stale data behind on every pod. Every built-in kind follows this (for example `catalog-backend/src/services/catalog-writes.ts`, `healthcheck-backend/src/config-mutations.ts`, `slo-backend/src/objective-writes.ts`, `automation-backend/src/automation-writes.ts`), and each plugin has a `*-gitops-parity.test.ts` that drives the router and the kind with the same fakes and compares the side effects. `scripts/gitops-kinds-use-services.test.ts` fails when a file that registers a kind writes a table directly or imports a drizzle schema module as a value.

A shared write function that a procedure's framework-run effects (`meta.emits`, `meta.deletes`) would normally follow takes a `caller: "rpc" | "internal"` argument and runs them itself for `"internal"` with `runDeclaredProcedureEffects` from `@checkstack/backend-api`, so they happen exactly once on either path.

Keep a kind's schema and its documentation (`docs`: description, examples, what applying does) in one module next to the kind's definition, and register the reconcile logic from a function in its neighbor (the catalog does this in `catalog-gitops-kinds.ts` and `catalog-gitops-register.ts`). The repository-wide kind-docs test then validates every example against the real schema without a database.

## Deriving the spec from the editor form

Do not write a kind's spec by hand when the object already has an editor form or a create contract. Derive it with `toGitOpsSpec` from `@checkstack/gitops-common`, so a field, a bound or a default added to the form reaches GitOps (and the AI propose tools) at once:

```ts
import { toGitOpsSpec } from "@checkstack/gitops-common";
import { sloObjectiveForm } from "@checkstack/slo-common";

export const sloSpec = toGitOpsSpec({
  form: sloObjectiveForm,
  // Resource pickers become entity references by name.
  refs: {
    systemId: { as: "systemRef", kind: "System" },
    healthCheckConfigurationId: { as: "healthcheckRef", kind: "Healthcheck" },
  },
  // Optional: rename, omit or override fields, or reword their descriptions.
  describe: { target: "Target availability in percent, for example 99.9." },
});

// specSchema: sloSpec.specSchema
// reconcile:  const value = await sloSpec.toFormValue({ spec: entity.spec, resolveRef });
```

- Every `field.resource` must be mapped in `refs`, or `toGitOpsSpec` throws at load: a raw id does not belong in YAML.
- Fields with a default become optional in the spec, so a sync that leaves them out keeps the stored value. Pass `keepDefaults: true` to derive the form unchanged (the Automation kind does this so its whole-definition checks stay intact).
- `toFormValue` maps the spec back to the form's keys and resolves every reference, naming the one it cannot resolve.

The SLO, Healthcheck, Automation, Satellite, System, Group and Environment kinds are derived this way. `scripts/gitops-kind-docs.test.ts` freezes the documented YAML of these kinds (`scripts/fixtures/gitops-kind-examples.json`), so a derived spec can never stop accepting YAML that worked before.

## The contract package

Everything a contributing plugin imports lives in `@checkstack/gitops-backend-api`: the `entityKindExtensionPoint` and its handle `GitOpsKindExtensionPoint`, the definition types (`EntityKindDefinition`, `EntityKindExtensionDefinition`, `ReconcileContext`, `KindDocsInput`), the provider-type contract (`gitopsProviderTypeExtensionPoint`, `GitOpsProviderType`, the `Scraper` types) and the `gitopsHooks`. `@checkstack/gitops-backend` exports no contract; the registries behind the extension points are internal. The handle is a narrow interface, so the registry's own methods never become public surface.

## Who owns a kind name

Kind names (`System`) and extension namespaces (`healthchecks`) are the vocabulary authors write in their git repositories, so they are NOT plugin-qualified: renaming them would rewrite users' manifests. Ownership is attributed instead. Every kind and extension records the plugin that registered it (shown on the Kind registry page), a second registration of the same `apiVersion` and `kind` (or the same extension namespace on one kind) throws at boot naming both plugins, and an extension namespace that equals a field of the base kind's own `spec` throws too (it would silently replace that field).

### Reserved first-party namespace

The names above are shared, so first-party names are reserved. The host decides who is first-party from the package it loaded (`PluginMetadata.firstParty`: `true` for a `@checkstack/*` package, `false` for any other; a plugin cannot set it itself). A third-party plugin:

- cannot register a kind with the same name as a first-party kind, nor one that only reads like it (`SYSTEM`, `S-ystem`): the registration throws at boot with a message naming the first-party kind and its plugin;
- may extend any kind (first-party or its own), but only under its own namespace: the plugin id or the plugin id plus a hyphenated suffix (`acme-pagerduty`, `acme-pagerduty-routing`). A namespace that reads like a first-party namespace, or equals a field of the kind's own `spec`, throws;
- loses a name a first-party plugin claims later (load order is arbitrary, so a first-party release that adds `Dashboard` wins over a third-party `Dashboard`); the host logs a warning naming both plugins.

```ts
// A third-party plugin extends the first-party System kind under its own namespace.
env.getExtensionPoint(entityKindExtensionPoint).registerKindExtension({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "System",
  namespace: "acme-pagerduty",
  specSchema: z.object({ serviceId: z.string() }).optional(),
  reconcile: async ({ extensionSpec }) => {
    // ...
  },
});
```

Kind documentation takes `Text` for every sentence a person reads (`summary`, `description`, example titles, notes), so a plain English string stays valid and a message reference makes it translatable.

## Repository provider types

The hosts GitOps reads from are a registry that the platform ships empty: GitHub and GitLab are the plugins `gitops-github` and `gitops-gitlab`, built on the same contract a third party uses. A plugin adds a host on `gitopsProviderTypeExtensionPoint` with `register`:

```ts
import { gitopsProviderTypeExtensionPoint } from "@checkstack/gitops-backend-api";
import { gitProviderConfigForm } from "@checkstack/gitops-common";

env.getExtensionPoint(gitopsProviderTypeExtensionPoint).register({
  id: "gitea",
  label: "Gitea",
  icon: "GitBranch",
  configForm: gitProviderConfigForm({
    targetPlaceholder: "my-org or my-org/my-repo",
    targetDescription: "An organization to scan, or owner/repo for one repository.",
    baseUrlPlaceholder: "https://gitea.example.com/api/v1",
    baseUrlDescription: "self-hosted Gitea",
    tokenPlaceholder: "Access token",
    tokenDescription: "A token that can read the repositories.",
  }),
  scraper: giteaScraper,
  sourceUrl: ({ baseUrl, repository, filePath }) =>
    `${baseUrl ?? "https://gitea.example.com"}/${repository}/src/branch/HEAD/${filePath}`,
});
```

- The stored id is `<pluginId>.<id>` (`gitops-github.github`): the contributing plugin qualifies the local id, so two plugins never collide. A duplicate throws naming both plugins and the type leaves with its plugin on uninstall.
- A provider type is a registry entry like any other, so it can set `order`, `docsUrl` and the rest of the [shared metadata](/checkstack/developer-guide/backend/registries/). `label` and `description` are `Text`. `icon` is any `IconName`, including the brand marks the UI ships (`"Github"`, `"Gitlab"`); the provider list and editor draw it, so the platform never special-cases a host.
- `sourceUrl` is the type's own link builder for a synced file (return `null` when no stable link exists). The platform has no host-specific URL logic.
- Secret config fields are read from the form (fields built with `field.secret`), never listed a second time.
- `config` is an optional `Versioned` for the type-specific fields kept in the provider row's JSON `config`. Rows record the version they were written at (`config_version`), and a row older than the type's current version runs the migration chain when it is read.
- `preview` returns a JSON-serializable plan object.

`gitops.listProviderTypes` serves every type (qualified id, label, icon, form as JSON Schema); the provider editor renders it and `createProvider({ type, config })` / `updateProvider({ id, config })` validate the config against it (an update replaces the whole config and keeps the stored token when `authToken` is omitted). The AI dry run of both procedures checks the config against the same form.

## Locking managed objects

An object that a GitOps manifest manages is read-only in the UI and over the API. Declare which procedures write such an object in the contract, once, and the RPC pipeline refuses the write BEFORE the handler runs:

```typescript
updateSystem: proc({
  userType: "user",
  access: [catalogAccess.system.manage],
  instanceAccess: { by: "id", idParam: "id" },
  gitops: { kind: "System", idParam: "id" }, // input field that carries the entity id
  ai: { label: "Update system", effect: "mutate", description: "Update a system." },
})
```

`kind` is the GitOps kind, `idParam` the input field holding the managed entity's id. The pipeline asks `coreServices.gitopsLock` (provided by gitops-backend) and throws FORBIDDEN `"<kind> is managed by GitOps and cannot be modified manually."` for a locked object, after authorization and before the handler. Never hand-write the check in a handler. Test each declared procedure both ways, locked (FORBIDDEN, handler untouched) and unlocked (handler reached); `core/catalog-backend/src/gitops-lock.test.ts` shows the table form with a coverage assertion that the cases equal exactly the procedures declaring `meta.gitops`.

### `EntityKindDefinition<TSpec>` Interface

| Property | Type | Description |
|----------|------|-------------|
| `apiVersion` | `string` | API version (e.g., `"checkstack.io/v1"`) |
| `kind` | `string` | Unique kind name (e.g., `"System"`, `"Healthcheck"`) |
| `specSchema` | `z.ZodType<unknown, TSpec>` | Zod schema for the `spec` section; `TSpec` is its INPUT type (`z.input<typeof schema>`) |
| `reconcile` | `(params) => Promise<{ entityId }>` | Create/update handler |
| `delete` | `(params) => Promise<void>` | Optional cleanup handler |
| `docs` | `KindDocsInput` | Self-documentation shown in the Kind registry, the docs and to AI agents (see [Documenting a kind](#documenting-a-kind)) |
| `readAccess` | `AccessRule` | The read rule of the object the kind manages (for example `catalogAccess.system.read`). Provenance of the kind is shown only to callers who can read the object; without it only `gitops.provider.read` holders see it. Every shipped kind declares it |
| `validate` | `(params) => KindSpecIssue[]` | Optional semantic checks that need live data; shared by sync and the validator |

`reconcile` receives the spec exactly as the manifest wrote it, once the registry has checked it against `specSchema`: it is not transformed, so a kind that upgrades old shapes sees them. Type the definition as `EntityKindDefinition<z.input<typeof mySpecSchema>>` and, when you need the schema's defaults applied, parse it yourself (`const spec = mySpecSchema.parse(entity.spec)`, as the `SLO` kind does). Reading a field the schema does not declare, or relying on a default without parsing, is a compile error.

`register(definition)` takes only the definition. The handle from `env.getExtensionPoint(entityKindExtensionPoint)` is bound to your plugin, so the registry groups kinds by the plugin's `title` and links each kind to its owner without you passing metadata.

### Reconcile Parameters

```typescript
reconcile: async ({
  entity,            // Full envelope (metadata + the spec as authored, schema-checked)
  existingEntityId,  // Set on updates (from previous reconcile)
  context,           // Logger + resolveEntityRef helper
}) => { ... }
```

### Delete Parameters

```typescript
deleteProcedure: itemsContract.deleteItem, // required whenever `delete` is set
delete: async ({
  entityName,  // The metadata.name from the removed descriptor
  entityId,    // Plugin-specific ID from provenance (if available)
  context,     // Logger + resolveEntityRef helper
}) => { ... }
```

A kind that deletes must name the contract procedure the API deletes the same object with (`deleteProcedure`); the type rejects a `delete` without it. After `delete` succeeds the registry runs that procedure's declared `deletes` effect, so a GitOps delete releases the object's team grants exactly like the API delete (`autoAuthMiddleware`). When the procedure declares `deletes` and the auth service is not bound yet, the delete fails before anything is removed. `scripts/gitops-kind-docs.test.ts` checks that every deletable kind whose object is team-scopable names a procedure that releases grants on the object's own resource type.

## Registering a Kind Extension

Extensions let a plugin add namespaced fields to another plugin's kind. For example, the healthcheck plugin extends `System` to allow health check assignments:

```typescript
// healthcheck-backend/src/index.ts
kindRegistry.registerKindExtension({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "System",
  namespace: "healthcheck",   // Fields appear under spec.healthcheck

  specSchema: z.array(
    z.object({
      ref: entityRefSchema,                             // { kind, name }
      degradedThreshold: z.number().int().min(1).optional(),
      unhealthyThreshold: z.number().int().min(1).optional(),
    }),
  ).optional(),

  reconcile: async ({ entity, extensionSpec, entityId, context }) => {
    // `entityId` is the System's plugin-specific ID (from the base reconciler).
    // `extensionSpec` is spec.healthcheck PARSED with specSchema (defaults applied).
    for (const entry of extensionSpec) {
      const configId = await context.resolveEntityRef({
        kind: entry.ref.kind,
        entityName: entry.ref.name,
      });
      if (configId) {
        await assignHealthcheck({ systemId: entityId, configId });
      }
    }
  },
});
```

### `EntityKindExtensionDefinition<TExtensionSpec>` Interface

| Property | Type | Description |
|----------|------|-------------|
| `apiVersion` | `string` | API version of the kind being extended |
| `kind` | `string` | The kind being extended (e.g., `"System"`) |
| `namespace` | `string` | Unique namespace under `spec` (convention: your plugin ID) |
| `specSchema` | `z.ZodType<TExtensionSpec>` | Zod schema for the extension fields (should be `.optional()`); `reconcile` gets the namespace's value parsed with it |
| `reconcile` | `(params) => Promise<void>` | Called with the base kind's `entityId` |
| `docs` | `KindExtensionDocs` | Summary, description and an example of the namespace |
| `validate` | `(params) => KindSpecIssue[]` | Optional semantic checks of the namespace |

`registerKindExtension(definition)` is bound to your plugin the same way, so the extension is credited to it on the kind's page.

### Extension Registration Order

Extensions can be registered **before** the base kind is registered. The registry stores them and merges them once the base kind is registered. This removes cross-plugin load-order dependencies.

## Entity References

Use Kubernetes-style structured references to create dependencies between entities:

```yaml
# A System that references a Healthcheck
apiVersion: checkstack.io/v1
kind: System
metadata:
  name: payment-api
spec:
  healthcheck:
    - ref:
        kind: Healthcheck        # The kind of the referenced entity
        name: payment-db-check   # The metadata.name of the referenced entity
```

Validate a reference whose target kind is fixed with `entityRefTo(kind)` from `@checkstack/gitops-common`. Its `kind` is a literal, so a manifest that points a System field at a Healthcheck is a schema error instead of storing a health check id as a system id:

```typescript
import { entityRefTo } from "@checkstack/gitops-common";

const mySchema = z.object({
  ref: entityRefTo("Healthcheck"), // { kind: "Healthcheck", name: string }
});
```

`toGitOpsSpec` uses it for every mapped reference field. `entityRefSchema` (any kind) remains for code that reads references generically.

### Automatic Dependency Resolution

The reconciliation engine automatically detects entity refs in specs using `extractEntityRefs()`. This walks the entire spec tree and collects all objects matching `{ kind, name }`. These are used to build a dependency graph and reconcile entities in topological order (dependencies first).

**You don't need to do anything special** - just use the `entityRefSchema` in your spec and the engine handles the rest.

## Reconciliation Lifecycle

The GitOps sync engine follows a strict **Collect → Sort → Reconcile** lifecycle:

```text
  Git Repository
       │
       ▼
┌──────────────┐     ┌──────────────┐     ┌──────────────┐
│   Collect    │ ──▶ │    Sort      │ ──▶ │  Reconcile   │
│              │     │              │     │              │
│ Discover all │     │ Topological  │     │ Process each │
│ YAML files,  │     │ sort using   │     │ entity in    │
│ parse and    │     │ entity refs  │     │ dependency   │
│ validate     │     │ (Kahn's alg) │     │ order        │
└──────────────┘     └──────────────┘     └──────────────┘
```

1. **Collect**: All YAML files matching the provider's path pattern are discovered, parsed, and validated against registered spec schemas.

2. **Sort**: Entities are topologically sorted based on their entity refs. If entity A references entity B, B is reconciled first. Cycles are detected and rejected with descriptive error messages.

3. **Reconcile**: Each entity is reconciled in dependency order:
   - The base kind's `reconcile()` is called first, returning an `entityId`.
   - Then each extension's `reconcile()` is called with that `entityId`.
   - Provenance records are created/updated to track the mapping.

### Provenance

Every reconciled entity gets a provenance record linking:
- The Git source (provider, file path, commit)
- The entity kind and name
- The plugin-specific entity ID

Provenance is scoped by provider: each provider has its own row per `(kind, name)`, and only ONE row per `(kind, name)` may hold a real object id (the owner; unique indexes enforce both). When a second provider declares a name another provider already owns, its sync of that document fails with a conflict error naming the owning provider and file, and its row keeps a `pending-` placeholder id. It never reconciles into the owner's object, and its orphan handling never deletes it. A reference resolves to the owner's object.

Two Postgres advisory locks keep this correct across pods: one per provider, so a recurring sync and a "Sync now" (or two pods) never reconcile one repository at the same time (the later run is skipped), and one per `(kind, name)` while a provider claims a name it does not own yet, so two providers creating the same new name at once produce one object and one conflict.

The provenance procedures (`getProvenance`, `listProvenance`, `listSyncedProvenance`, `listProvenanceEvents`, and the provenance facts in `validateManifest`) show a row only to a caller who can read the managed object: the kind's `readAccess` rule, globally or through a team grant, applied in the query before paging. Holders of `gitops.provider.read` and services see every row, including placeholders.

This enables:
- **Locking**: Resources managed by GitOps are locked from manual editing in the UI.
- **Orphan detection**: When a YAML file is removed, the orphaned provenance record enables cleanup (automatic or manual, based on the provider's deletion policy).

### Sync history

Next to the current provenance row, GitOps keeps a per-entity **sync history** in `provenance_events`. The reconciler appends an event only when something happened:

| Outcome | When |
|---------|------|
| `created` | The first successful reconcile of an entity (also when a previously failing first create finally applies). |
| `updated` | The content hash changed, or the same content finally applied after a failed reconcile. |
| `failed` | A reconcile failed. A broken file retried every sync interval is recorded once, until its content or error message changes. |
| `deleted` | The entity was deleted because its source file disappeared (auto deletion policy, or a confirmed orphan deletion). |

A resync of an unchanged, synced entity is never an event. History is bounded: each entity keeps its newest 50 events, older ones are pruned when a new event is appended. Writing history never fails a sync; an error is logged and the provenance row stays the source of truth.

Read it with `gitops.listProvenanceEvents` (default `provenance.read` rule, `meta.ai` read). The system hub uses it for a system's "Recent changes":

```ts
const { events } = await gitopsClient.listProvenanceEvents({
  kind: "System",
  entityIds: [systemId],
  limit: 20,
});
// newest first: [{ outcome: "updated", hash, previousHash, at, repository, filePath, ... }]
```

### Secret References

Use `${{ secrets.NAME }}` template syntax for sensitive values that should be resolved from the GitOps secret store:

```yaml
spec:
  config:
    password: "${{ secrets.my-database-password }}"
    # Also supports inline interpolation:
    connectionString: "postgres://user:${{ secrets.DB_PASS }}@host/db"
```

Secret resolution is **schema-driven** - only fields marked with `secret()` are resolved. This is the same annotation pattern used by DynamicForm for the admin UI:

```typescript
import { configString, secret } from "@checkstack/common";

const postgresConfigSchema = z.object({
  host: configString({}).describe("Hostname"),
  password: secret().max(4096).describe("Database password"),
});
```

#### Security Model

Secrets are **not pre-resolved** in the spec. Instead:

1. **Validation**: All referenced secrets are validated to exist at sync time. Missing secrets cause the entity to error immediately.
2. **Metadata guard**: Templates in `metadata` fields (`name`, `title`, `description`) are **rejected** to prevent secrets from leaking into display fields.
3. **Schema-driven resolution**: The plugin reconciler calls `context.resolveSecretsBySchema()` with the **typed schema** (e.g., the strategy config schema). Only fields annotated with `x-secret` are resolved - everything else is returned as-is.

This prevents a malicious actor from exfiltrating secrets via display fields or non-secret config fields.

> **Secret rotation**: When a secret is rotated via the admin UI, all entities referencing that secret are automatically flagged for re-reconciliation on the next sync cycle.

## ReconcileContext

Both kind and extension reconcilers receive a `ReconcileContext`:

```typescript
interface ReconcileContext {
  /** The platform `Logger`, scoped to this reconciliation */
  logger: Logger;

  /**
   * Resolve a GitOps entity name to its plugin-specific ID.
   * Used by extensions to look up cross-kind references.
   */
  resolveEntityRef: (params: {
    kind: string;
    entityName: string;
  }) => Promise<string | undefined>;

  /**
   * Schema-driven secret resolution. Walks the provided Zod schema,
   * finds fields annotated with secret(),
   * and resolves ${{ secrets.NAME }} templates only in those fields.
   * `warnings` names each template found in another field; it stays as it is.
   */
  resolveSecretsBySchema: <T>(params: {
    value: T;
    schema: z.ZodTypeAny;
  }) => Promise<{ resolved: T; warnings: string[] }>;

  /** Record a warning on the entity's sync status. Absent in previews and tests. */
  addWarning?: (message: string) => void;
}
```

**Usage in a reconciler:**

```typescript
reconcile: async ({ entity, context }) => {
  // Look up the strategy to get its typed schema (with x-secret annotations)
  const strategy = registry.getStrategy(entity.spec.strategy);

  // Resolve secrets using the strategy's schema — only x-secret fields are resolved
  const { resolved, warnings } = await context.resolveSecretsBySchema({
    value: entity.spec.config,
    schema: strategy.config.schema,
  });
  for (const warning of warnings) context.addWarning?.(warning);

  await createConfiguration({ config: resolved });
}
```

## Documenting a kind

A kind explains itself. Put the documentation on the definition, in the same module as the schema, so the Kind registry, the generated JSON Schemas, the docs and the AI tools all read one source. Add `.describe()` to every field of the spec schema: those descriptions become the field reference.

```typescript
import type { KindDocsInput } from "@checkstack/gitops-backend-api";

export const widgetDocs: KindDocsInput = {
  summary: "A widget: one sentence on what the kind represents.",
  description: "What it is and how it relates to other kinds (markdown).",
  whenToUse: "When to declare one, and when not to.",
  examples: [{ title: "Full example", yaml: "apiVersion: checkstack.io/v1\nkind: Widget\n..." }],
  minimalExample: "apiVersion: checkstack.io/v1\nkind: Widget\n...",
  references: [{ field: "spec.ownerRef", kind: "Owner", description: "Resolved by name." }],
  dependsOn: ["Owner"],
  secrets: "How secrets are referenced, if the kind takes any.",
  onApply: { update: "What a changed manifest does.", delete: "What removing it does." },
  notes: ["Gotchas worth knowing."],
};

env.getExtensionPoint(entityKindExtensionPoint).register({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "Widget",
  label: "Widget",
  specSchema,
  docs: widgetDocs,
  reconcile,
  // ... delete, deleteProcedure
});
```

Keep the schema and docs as exported constants apart from the `reconcile` code, so a test can register them without services. Every example must validate: the repository test `scripts/gitops-kind-docs.test.ts` assembles the real registry and runs `validateKindDocs` over every kind and extension, so an example that drifts from its schema fails CI.

### Semantic checks with `validate`

A schema cannot express "this strategy exists" or "a system cannot depend on itself". Add an optional `validate` hook on the kind or the extension that returns issues with a path and a fix. The reconciler runs it on every sync and the manifest validator runs the same function, so the two cannot disagree. A thrown error becomes an issue.

The manifest validator also runs `validate` on a spec the schema REJECTED, so it can report a semantic problem together with the missing fields. The hook therefore gets the unvalidated value: a kind's `entity.spec` is `Record<string, unknown> | undefined` and an extension's `extensionSpec` is `unknown`. Narrow what you read with a lenient zod schema, where a malformed field reads as absent instead of failing:

```typescript
const targetNamesSchema = z
  .array(
    z
      .object({ targetRef: z.object({ name: z.string() }) })
      .transform((entry): string | undefined => entry.targetRef.name)
      .catch(() => undefined),
  )
  .catch([]);

validate: ({ entity, extensionSpec }) =>
  targetNamesSchema.parse(extensionSpec ?? []).flatMap((name, index) =>
    name === entity.metadata.name
      ? [{ path: `[${index}].targetRef.name`, message: "A system cannot depend on itself.", fix: "Point targetRef at the upstream system." }]
      : [],
  ),
```

## Validating manifests

`gitops.validateManifest` checks manifest text with the rules of a real sync and reports every problem at once, each with a path, a line, a message and a fix: YAML syntax, the envelope, unknown kind or `apiVersion`, the merged spec schema, your `validate` hooks, secret templates, references (defined in the text, already synced or missing), duplicates, dependency cycles and the apply order. It is read-only and also tells what a sync would do per document (create, update or unchanged). Fields the schema does not know are reported as warnings, because a sync drops them.

The procedure needs only `gitops.kinds.read`, a default rule, so team-scoped managers who write manifests for their own objects can use it without a global GitOps rule. The same tool is available to AI agents together with `gitops.listKinds`, `gitops.getKind` and `gitops.getKindVariant`; the guidance section "Writing GitOps files" tells an agent to discover, draft and validate in that order.

## JSON Schemas for editors

GitOps publishes the JSON Schema of every kind over plain HTTP (not RPC, so never versioned and public, because the YAML language server cannot send credentials):

| URL | Content |
|-----|---------|
| `/api/gitops/v1/schemas/index.json` | Every published schema |
| `/api/gitops/v1/schemas/checkstack.json` | A document of any kind (use it for multi-document files) |
| `/api/gitops/v1/schemas/<Kind>.json` | One kind, including the extension namespaces installed on the instance |

Add a modeline at the top of a file (the Kind registry shows the exact line per kind) and VS Code with the YAML extension validates and completes while you type:

```yaml
# yaml-language-server: $schema=https://checkstack.example.com/api/gitops/v1/schemas/checkstack.json
```

The schemas are closed (`additionalProperties: false`), so a typo is flagged in the editor. Polymorphic config variants (a strategy or action config) are not part of the editor schema; they are listed in the Kind registry.

## Kind Registry Browser

The **Kind registry** page (**Settings > Personal > Developer tools > Kind registry**, `/settings/developer/kind-registry`) is the live reference for every kind registered on the instance. It has an overview (repository layout, multi-document files, apply order, secrets, drift and orphans), a searchable list of kinds grouped by plugin, a page per kind (about, fields, examples, extensions, variants, editor setup) with deep links such as `?kind=System&tab=fields`, and a **Validate YAML** panel that calls `gitops.validateManifest`.

Access is controlled by the `gitops.kinds.read` access rule (granted to all authenticated users by default).

## Example: Full Kind + Extension Registration

Here is a complete real-world example showing how the catalog and healthcheck plugins cooperate:

**Catalog plugin** registers `kind: System`:

```typescript
// catalog-backend/src/index.ts
kindRegistry.register({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "System",
  specSchema: z.object({}),

  reconcile: async ({ entity, existingEntityId, context }) => {
    const displayName = entity.metadata.title ?? entity.metadata.name;
    if (existingEntityId) {
      await entityService.updateSystem(existingEntityId, { name: displayName });
      return { entityId: existingEntityId };
    }
    const system = await entityService.createSystem({ name: displayName });
    return { entityId: system.id };
  },

  deleteProcedure: catalogContract.deleteSystem,
  delete: async ({ entityId }) => {
    if (entityId) await entityService.deleteSystem(entityId);
  },
});
```

**Healthcheck plugin** extends `System` and registers `kind: Healthcheck`:

```typescript
// healthcheck-backend/src/healthcheck-gitops-kinds.ts
kindRegistry.register({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "Healthcheck",
  specSchema: z.object({
    strategy: z.string().min(1),
    intervalSeconds: z.number().int().min(1),
    config: z.record(z.string(), z.unknown()),
  }),
  reconcile: async ({ entity, existingEntityId, context }) => {
    // Look up strategy — its typed schema carries x-secret annotations
    const strategy = registry.getStrategy(entity.spec.strategy);

    // Resolve secrets using the strategy's schema
    const resolvedConfig = await context.resolveSecretsBySchema({
      value: entity.spec.config,
      schema: strategy.config.schema,
    });
    return { entityId: configId };
  },
});

kindRegistry.registerKindExtension({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "System",
  namespace: "healthcheck",
  specSchema: z.array(
    z.object({
      ref: entityRefSchema,
      degradedThreshold: z.number().int().min(1).optional(),
      unhealthyThreshold: z.number().int().min(1).optional(),
    }),
  ).optional(),
  reconcile: async ({ extensionSpec, entityId, context }) => {
    // Assign health checks to the system
    for (const entry of extensionSpec) {
      const configId = await context.resolveEntityRef({
        kind: entry.ref.kind,
        entityName: entry.ref.name,
      });
      if (configId) {
        await assignToSystem({ systemId: entityId, configId });
      }
    }
  },
});
```

**Resulting YAML**:

```yaml
apiVersion: checkstack.io/v1
kind: System
metadata:
  name: payment-api
  title: Payment API
spec:
  healthcheck:
    - ref:
        kind: Healthcheck
        name: payment-db-check
      degradedThreshold: 2
      unhealthyThreshold: 5
---
apiVersion: checkstack.io/v1
kind: Healthcheck
metadata:
  name: payment-db-check
spec:
  strategy: postgres
  intervalSeconds: 60
  config:
    host: db.internal
    port: 5432
    database: payments
    user: monitor
    password: "${{ secrets.payment-db-password }}"
```

## Documenting polymorphic spec fields

When a kind's `spec` has a field whose shape depends on a sibling
discriminator value (a strategy id, an event id, an action id), register
per-variant documentation so the Kind Registry Browser and GitOps editor
can show the correct schema for the chosen variant. Each entry targets a
`fieldPath` and may be `conditions`-gated on the selected variant of
another field.

Use the eager method when the docs derive from data that is fully
available at registration time:

```ts
kindRegistry.registerSpecSchemaDocumentation({
  apiVersion: CHECKSTACK_API_VERSION,
  kind: "Healthcheck",
  fieldPath: "collectors[].config",
  variantId: "healthcheck.http",
  label: "HTTP collector",
  schema: httpCollectorConfigSchema,
  conditions: [{ fieldPath: "config", variantIds: ["healthcheck.http"] }],
});
```

> [!IMPORTANT]
> Eager registration takes a one-shot snapshot. If the docs derive from a
> registry that other plugins populate across their `init` /
> `afterPluginsReady` phases (which have no guaranteed cross-plugin
> ordering), that snapshot can capture a half-populated registry. Register
> a provider instead.

Use `registerSpecSchemaDocumentationProvider` for that case. The provider
is a thunk invoked on every describe (each time the kind-browser RPC is
queried), so the entries it returns always reflect the current registry
state, order-independently:

```ts
kindRegistry.registerSpecSchemaDocumentationProvider(() =>
  actionRegistry.getActions().map((action) => ({
    apiVersion: CHECKSTACK_API_VERSION,
    kind: "Automation",
    fieldPath: "actions[].config",
    variantId: action.qualifiedId,
    label: action.label,
    schema: action.config.schema,
    conditions: [
      { fieldPath: "actions[].action", variantIds: [action.qualifiedId] },
    ],
  })),
);
```

The `Automation` kind uses this for `triggers[].config` and
`actions[].config`, because its triggers and provider actions are
contributed by many plugins after automation-backend's own
`afterPluginsReady` runs.

## Other built-in kinds and extensions

For the full operator-facing list of kinds Checkstack ships out of the
box (`SLO`, `Satellite`, the `System.dependencies` extension, the
`Healthcheck.anomaly` and `System.anomaly` extensions, etc.) including
ready-to-copy YAML examples, see
[GitOps kind reference](/checkstack/user-guide/reference/gitops-kinds/).

## Troubleshooting

### Kind Not Appearing in Registry

1. Verify your plugin is loaded (check Admin → Plugins)
2. Ensure `entityKindExtensionPoint` is imported from `@checkstack/gitops-backend-api`
3. Check that `register()` is called from `init`, on the handle returned by `env.getExtensionPoint(entityKindExtensionPoint)` (calling `getExtensionPoint` in `register()` throws)

### Extension Not Merging

1. Verify the `apiVersion` and `kind` match the base kind exactly
2. Check that the `namespace` is unique (no other extension uses the same namespace for the same kind)
3. Extension schemas should be `.optional()` so descriptors without the extension still validate

### Reconcile Not Called

1. Verify the provider's path pattern matches your YAML file location
2. Check the Sync Status tab for error messages
3. Ensure the `apiVersion` and `kind` in your YAML match a registered kind

### Dependency Cycle Detected

The reconciler rejects circular entity references. Check the error message for the cycle path and restructure your descriptors to break the cycle.
