# Dependency direction

Dependencies in this monorepo flow **one way only: from the specific to the
general**. A more-general (platform / host / infrastructure) package must NEVER
import a more-specific (domain / capability) package. If you ever feel the urge
to add such an import, you have found a design error — invert it (see below).

## The layers (general ➜ specific)

From most general (bottom, depended-upon) to most specific (top, depends-down):

1. **Foundation** (the bottom layer, below platform and domain): exactly
   `@checkstack/common`, `@checkstack/backend-api`, `@checkstack/frontend-api`
   and `@checkstack/ui` (the explicit `FOUNDATION_PACKAGES` list), plus the
   tooling packages `@checkstack/tsconfig` / `@checkstack/scripts` and the
   `*-utils` helpers. See "Foundation layer" below.
2. **Platform / host plugins**: the cross-cutting mechanisms other plugins plug
   INTO — e.g. `auth-*`, `automation-backend`, `ai-backend`,
   `integration-backend`, `command-backend`, `status-page-backend`. These OWN
   extension points and generic registries.
3. **Domain / capability plugins**: the concrete features — `catalog-*`,
   `healthcheck-*`, `incident-*`, `maintenance-*`, `slo-*`, `anomaly-*`,
   `dependency-*`, and everything under `plugins/`.

A package may depend on its own layer and any layer **below** it. It may NOT
depend on a layer **above** it. Concretely:

- A **platform** package must not import a **domain** package — not its
  `*-backend`, not its `*-frontend`, and **not its `*-common`** "just to
  special-case it". `status-page-backend` importing `healthcheck-common` /
  `catalog-common` to resolve domain data was exactly this error.
- A **domain** plugin depends on the **platform** (to get its extension points,
  base API, UI kit), never the reverse.

## Foundation layer

The four foundation packages (`@checkstack/common`, `@checkstack/backend-api`,
`@checkstack/frontend-api`, `@checkstack/ui`) sit BELOW platform and domain
plugins and must never import, or declare a dependency on, any domain package.
A domain contract that is only used by one domain does not belong in the
foundation: the health-check strategy/collector contracts used to live in
`@checkstack/backend-api` and now live in `@checkstack/healthcheck-backend-api`
(no re-export; import from the owning package).

Guards:

- `bun run check:dependency-direction` reads every `package.json`; the list is
  `FOUNDATION_PACKAGES` and the check is `findFoundationViolations` in
  `core/scripts/src/doctor/dependency-direction.logic.ts`.
- `scripts/foundation-domain-free.test.ts` scans the foundation (and the host,
  `core/backend`) SOURCES for domain imports, so a transitive import that happens
  to resolve still fails.

## `*-common` packages are leaves

A `*-common` package carries contracts, schemas, types, and pure helpers. It may
depend on `@checkstack/common`, `@checkstack/frontend-api` (for slot/route
defs), and **other `*-common` packages it genuinely references** (e.g. a cross-
plugin RPC `ClientDefinition` or shared schema). It must **never** depend on any
`*-backend` or `*-frontend`. A backend/frontend depending on another plugin's
`*-common` (for its API client def or schemas) is fine and is the normal way to
make a cross-plugin RPC call.

## How to invert a wrong dependency: extension points

When a platform package needs domain data or behavior, it must **define an
extension point (or a registry / interface)** and let the owning plugin
**contribute** the implementation. The owning plugin imports the platform; the
platform stays ignorant of the owner.

> [!IMPORTANT]
> The platform DEFINES the contract (the extension-point shape, and any shared
> schemas/types in the platform's own `*-common`). The owning DOMAIN plugin
> SUPPLIES the implementation by registering against that contract in its
> `register()`/`init()`. Registration is buffered behind the extension point, so
> load order does not matter.

Reference patterns already in the tree:

- `automationActionExtensionPoint` (automation-backend) — plugins contribute
  actions; automation-backend imports no capability plugin.
- `aiToolExtensionPoint` / `aiGuidanceExtensionPoint` /
  `aiScriptContextExtensionPoint` (defined in `ai-backend-api`, implemented by
  ai-backend) - plugins register their hand-authored AI tools, task guidance and
  script contexts; ai-backend imports no capability plugin. Contract-projected
  tools need no extension point: they come from the contract's `ai` metadata.
- `statusWidgetTypeExtensionPoint` (status-page-backend) — owning plugins
  (healthcheck/incident/maintenance/announcement) contribute their status-page
  widgets, so `status-page-backend` imports no domain package (not
  `healthcheck-*`, `incident-*` or `maintenance-*`, nor their `*-common`).

Minimal shape:

```ts
// platform-backend: define the point + a generic registry
export interface FooExtensionPoint {
  registerFoo(def: FooDefinition, meta: PluginMetadata): void;
}
export const fooExtensionPoint = createExtensionPoint<FooExtensionPoint>("platform.foo");

// domain-backend: import the PLATFORM and contribute (never the other way round)
env.getExtensionPoint(fooExtensionPoint).registerFoo(myFooImpl, pluginMetadata);
```

If verifying a resource the platform doesn't own (e.g. "can this user read this
system?"), put the check in the OWNING plugin's `*-common` (e.g.
`catalog-common`'s `assertCatalogResourcesReadable`) and call it from the
contributor — never reach back up into the platform.

## Shared settings have their own owner

A setting several plugins read is never owned by one of its consumers: a
consumer would then depend on a sibling feature just to read configuration,
and the setting would sit under that feature's settings page. Give the setting
a small platform plugin of its own (contract, `defineSettings`, settings page),
add it to `SHARED_SETTING_OWNERS` in `scripts/settings-ownership.test.ts`, and
let each consumer depend on that plugin's `*-common`. See `ia-placement.md`
rule 3a.

## Domain frontends and backends are leaves

A DOMAIN plugin's `*-frontend` must not depend on (package.json) or import
(source) ANOTHER domain plugin's `*-frontend`, and a DOMAIN plugin's `*-backend`
must not depend on or import ANOTHER domain plugin's `*-backend`. A domain
package may use other domain plugins' `*-common` and `*-backend-api`, platform
packages, and the foundation packages. What two domain packages share goes in the
owner's contract:

- Frontends: the owning plugin's `*-common` (a slot definition and its context
  type, a pure helper, a hook over its contract), or the other plugin fills a
  slot the first one renders.
- Backends: the owning plugin's `*-backend-api` **contract package**
  (`checkstack.type: "backend-api"`): extension points, hook definitions,
  contributor / reader interfaces and constants. It is the backend equivalent
  of `*-common`: `@checkstack/catalog-backend-api` (`systemHubExtensionPoint`,
  `SystemHubContributor`, `CATALOG_SYSTEM_ENTITY_KIND`),
  `@checkstack/healthcheck-backend-api` (`healthCheckHooks`,
  `HEALTH_ENTITY_KIND`, `classifyHealthChange`),
  `@checkstack/dashboards-backend-api` (`dashboardBlockExtensionPoint`, the
  snapshot reader interfaces). The owning backend implements the contract and
  never re-exports it; contributors import the contract package.

A contract package is implementation-free: it depends only on
`@checkstack/backend-api`, `@checkstack/common`, its owner's `*-common` (and
platform `*-common` packages for types it names) and `zod`, never on a
`*-backend` or `*-frontend`. If a contract type needs an implementation type (a
service class, a db schema), declare an interface in the contract package and let
the owner implement it. The same rule applies to plugins outside the monorepo:
`checkstack-scripts doctor` classifies by package suffix and scope, so a
third-party backend depends on a core domain plugin's `*-backend-api`, never its
`*-backend`.

Enforced by `bun run check:dependency-direction` (package.json: domain backend ->
domain backend, domain frontend -> domain frontend, contract -> any
backend/frontend) and the ESLint rules
`checkstack/no-cross-domain-frontend-imports` and
`checkstack/no-cross-domain-backend-imports` (imports, flagged while editing,
sharing one implementation in `scripts/eslint-rules/cross-domain-imports.mjs`).
All read `DOMAIN_PLUGINS` / `PLATFORM_PLUGINS` from
`core/scripts/src/doctor/dependency-direction.logic.ts`.

## No platform -> domain exception: resource deletion is a foundation hook

There is NO allow-list of domain packages a platform package may import. A
platform package that stores a bare id of someone else's resource (a system, a
group, an environment) cleans up through the generic, typed foundation hook
`coreHooks.resourceDeleted` (`core.resource.deleted`, from
`@checkstack/backend-api`): durable, cluster-wide, subscribed with `onHook` in
`work-queue` mode. Its payload is `{ resourceType, ids }` (a qualified resource
type, validated by zod). A PLATFORM consumer removes whatever it stores for the
ids and names no owner; a DOMAIN consumer filters on the owner's exported type
constant (`catalogResourceTypes.system` from `catalog-common`).

## Checks

- After adding/removing any `@checkstack/*` dependency, run
  `bun run typecheck:references:generate` and commit the tsconfig changes
  (see [`typecheck.md`](./typecheck.md)). The reference graph is generated from
  `package.json` deps.
- `bun run check:dependency-direction` fails when a platform package
  (`auth`, `automation`, `ai`, `integration`, `command`, `status-page`,
  `triage`, `satellite`, `notification`, `gitops`, `secrets`,
  `script-packages`, `telemetry`, `usage-reporting`, `problems`, in any of `-common` / `-backend-api` / `-backend` / `-frontend`) depends on
  a domain package, when a domain `*-backend` / `*-frontend` depends on another
  domain `*-backend` / `*-frontend`, or when a `*-backend-api` contract package
  depends on a `*-backend` / `*-frontend`. The lists live in
  `core/scripts/src/doctor/dependency-direction.logic.ts`; there is no allowlist.
  Docs: `docs/src/content/docs/developer-guide/architecture/dependency-direction.md`.
- A pruned back-edge / dependency cycle reported by the generator is a **smell**:
  it usually means a platform package is reaching into a domain package. Fix the
  direction rather than living with the cycle.
- Smell test before adding an import: "Is the thing I'm importing MORE specific
  than the package I'm editing?" If yes, stop and add an extension point instead.
