---
title: "Status pages"
description: "How operator-built public status pages stay isolated, team-scoped, and extensible."
---

Status pages let operators compose a public-facing page from widgets (system health, uptime, incidents, scheduled maintenance) and content blocks, bind each widget to chosen resources, and publish it. The hard requirement is isolation: a published page must reveal only the data in the widgets the operator placed on it, and the public surface must never expose the rest of the platform.

## The isolation invariant

The public surface is a short fixed list, `PUBLIC_HOST_PROCEDURES`: every procedure of the status page contract with `userType: "public"`. It reads the page, one incident, one maintenance window and mention names, and it manages a visitor's email subscription. `statuspage.getPublishedStatusPage` returns the page layout plus, per block, the widget's already-resolved, field-allow-listed `data` DTO. The public renderer calls no other plugin, so it cannot enumerate anything that is not on the page.

Three gates enforce this end to end:

- **Edit-time (RLAC).** You can only bind a resource to a widget if you can access it. You cannot expose what you cannot see. A widget that names systems or groups checks them with `assertCatalogResourcesReadable({ client, systemIds, groupIds })` from `@checkstack/catalog-common`, called with a client that acts as the user.
- **Publish-time (audit).** `publishStatusPage` re-checks, via a USER-scoped loopback client, that the editor can read every bound resource, then snapshots the draft into the published layout and emits a `statuspage.page.published` hook recording exactly which resources were exposed, by whom.
- **Render-time (allow-list).** Each widget type's `resolvePublic` runs as the trusted service principal (so it can read the bound resources regardless of the anonymous caller's grants) but emits only its DTO shape. The service re-validates the returned value against the widget's `dtoSchema`, so a resolver that accidentally returns extra fields fails closed. Internal fields - config, ids, `createdBy` on incident/maintenance updates - are never copied into a DTO. Because the resolver reads as the service, it must drop objects a team marked PRIVATE itself: the incident and maintenance widgets subtract `auth.listPrivateObjectIds({ objectType })` (cached per page resolve with `ctx.cache`) from both `resolvePublic` and `resolveDetail`, so a private incident on a published system is never shown.

Each binding carries an optional public `label` so internal names need not be exposed.

## The overall-status summary

`getPublishedStatusPage` also returns an `overallStatus` summary - a page-wide rollup the public header renders as a banner:

```ts
type OverallStatusSummary = {
  status:
    | "operational"
    | "degraded"
    | "partial_outage"
    | "major_outage"
    | "maintenance"
    | "unknown";
  label: string; // default banner copy, e.g. "All systems operational"
};
```

It is derived by the **pure** `deriveOverallStatus({ blocks })` function in `@checkstack/status-page-common` from the page's **already-resolved blocks** - the same field-allow-listed `data` DTOs the public surface receives. It never reads from any domain plugin (healthcheck, incident, maintenance), so it cannot widen the exposure surface: a private system that is not on the page contributes nothing.

A page has ONE overall rule, `rollupOverallStatus` from `@checkstack/status-page-common`, used by both the page header and the banner widget, so the two never disagree:

- `unknown` is ignored unless nothing else is known.
- When some, but not all, known statuses are `major_outage`, the result is `partial_outage`; when all of them are, `major_outage`.
- Otherwise the worst status wins: `partial_outage` > `degraded` > `maintenance` > `operational`. `maintenance` ranks below any degradation or outage (an active outage during a maintenance window is still an outage to a visitor).

When the page has a banner widget, the banner is the page's overall verdict (its author chose which systems it covers): `overallStatus` takes the banner's status and the public header shows no second banner. Otherwise the rule runs over every status a block contributes (each `systemHealth` / `groupStatus` item, the `currentStatus` of an `uptime` block (never its bars, which are history), and the `impact` of each OPEN incident in an `incidents` block). `unknown` is the result only when no widget contributed any status at all - an empty page, or a page of purely content widgets. Because it is pure, the rule is unit-tested directly (`overall-status.test.ts`).

A widget type contributes to the rollup automatically if its DTO carries the public `status` enum in one of the shapes above; content-only widgets (text, heading, links, image, divider) are ignored.

### One status rule, public and signed-in

A system reads the same on a public page as on Home, the Systems list and its own page, except that a public page leaves out internal problems. The health widgets (`banner`, `systemHealth`, `groupStatus`) resolve each system with `resolvePublicSystemStatus`: the app's one system status (`resolveSystemStatus` from `@checkstack/triage-common`, the worst of the triage issue verdict and the measured check health) mapped onto the public vocabulary with `statusKindToPublic` from `@checkstack/status-page-common`. So an open major incident reads `degraded`, a critical incident or a failing check `major_outage`, and an in-progress maintenance `maintenance`. The triage issues are read as the trusted service. Only issues whose kind sets `countsForVisitors` are used (checks, incidents, maintenances and dependency problems), and only their status and environment id are kept: a missed SLO or an anomaly degrades the system for signed-in people and leaves the public page alone; on a page that publishes specific environments, only environment-less issues and issues of a published environment count. If triage does not answer, the widgets fall back to the measured health plus in-progress maintenances, and a system without a known problem reads `unknown` instead of `operational`. The same applies when `getIssues` names a source in `failedSourcesForVisitors`.

The incidents widget sets `impact` on each open incident by the same severity rule triage uses (`incidentSeverityToKind`), so the banner rolls up an open major incident even when its systems have no health widget on the page. `scripts/system-status-consistency.test.ts` feeds the same scenarios through every surface, the status page included, and fails when one of them disagrees.

## Publishing is a deliberate, audited exposure

Publishing is a one-time, deliberate decision to expose the bound resources' public-safe status, recorded by the `statuspage.page.published` audit hook (which lists exactly which resources were exposed, by whom). It is NOT re-gated on every public request: the data a widget shows was published because the operator chose to expose it, so tying a public page's availability to one editor's later, mutable role would be both a reliability risk on an anonymous surface and arguably less correct than the explicit-publish model. The revocation path is **unpublish** (or removing the widget and re-publishing - which re-emits the audit hook with the new exposed set). Bindings resolve live by id, so deleting a bound resource degrades the widget to nothing; recreating a resource under the same id would re-expose it (ids are UUIDs, so reuse does not happen in practice).

## Team scoping (RLAC)

A status page is a team-scopable resource (`statuspage.page`). It is created through the standard create-mode flow (`instanceAccess: { by: "create" }` + the owning-team picker), team-owned via the relation-tuple store, and resolvable by name in the Teams admin through the `ResourceResolverRegistry`. `page.read` / `page.manage` gate the authenticated builder (editing and saving drafts, unpublishing); publishing, custom domains and the subscriber list need the separate global `statuspage.publication.manage` rule (capability "Publish status pages"), so a team owner edits a page but cannot put it on the internet, nor widen the audience of a page that is already published (`publication-gate.ts`); the public read is a separate `published.read` rule, default-granted to the anonymous role (revoke it to switch public status pages off platform-wide). Per-page `visibility` (`public` or `authenticated`) is enforced in the handler on top of that.

## Custom domains

A published page can be served on its own host - `status.acme.com` - so visitors never see a Checkstack admin URL. The public surface is isolated from the admin app at three layers: data, network, and code. This page covers the model; for the operator walkthrough (DNS records, ingress and Caddy/Cloudflare TLS, troubleshooting) see [Serve a status page on a custom domain](/checkstack/user-guide/guides/serve-a-status-page-on-a-custom-domain/).

### Setting one up

In the builder, open the **Custom domain** section, enter the host, and click **Set domain**. Checkstack issues a one-time DNS TXT verification token; add it as a TXT record, then click **Verify**:

```env
# DNS record proving ownership (exact values are shown in the builder)
_checkstack-verify.status.acme.com  TXT  cs-verify-3f2a...
```

A domain routes only once it is verified AND the page is published AND its visibility is `public` - the backend gates on all three (`resolveByHost`), so an unverified, unpublished, or `authenticated`-only page serves nothing on a custom domain. Point the domain at your Checkstack ingress (CNAME or A record) and make sure your edge terminates TLS for it (see below).

Host lookups are cached per pod for about 60 seconds (both hits and misses). So a freshly verified+published domain begins routing within ~60s, and - the inverse operators hit most - if the domain was visited before setup was finished, the cached negative result means it can keep showing "not available" for up to ~60s after you finish. Removing a custom domain likewise stops routing within that window (the page content, however, respects unpublish immediately - it is read live, not host-cached).

### The locked-down surface

When a request arrives on a verified custom domain, the platform serves ONLY the public surface and refuses everything else with a 404. This is enforced server-side in a host-routing middleware, so it holds regardless of what any client tries:

- Allowed: the public procedures (`PUBLIC_HOST_PROCEDURES`), `/api/config` (which returns only `{ baseUrl, publicHost: { slug } }`), the public bundle's static assets, and the on-demand-TLS hook.
- Refused: every other `/api/*`, all of `/rest/*`, the admin docs (`/checkstack/*`), and the platform endpoints (`/.checkstack/*` readiness, `/.well-known/jwks.json`).

On a custom domain, `/api/config` returns THAT domain as `baseUrl` (never the admin origin), so the bundle's RPC client can only ever call back into this same locked-down host. The net effect: a published page can reach only these procedures, and each of them enforces published + visibility + the field allow-list. There is no path from the public host to any other plugin's data.

> [!IMPORTANT]
> Host resolution honors the edge proxy. Many deployments sit behind a reverse proxy or ingress that rewrites the `Host` header to an internal service name and forwards the ORIGINAL public host as `X-Forwarded-Host`. The host routing, the `/api/config` origin and the WebSocket gate all use one helper, `matchPublicRequest`, which looks at `Host` and at every hop of `X-Forwarded-Host`. The lockdown applies as soon as one of them is a configured public domain, so neither a proxy that rewrites `Host` nor a visitor who sends an `X-Forwarded-Host` of their own gets the admin app on a public domain.

### A separate public bundle

The custom-domain host loads a minimal public bundle that ships NONE of the admin app - no sidebar, auth, signals, command palette, or general plugin loader. The bundle is `core/frontend`'s public-app (`@checkstack/frontend`'s `public-app.tsx`), which renders the page WITHOUT the admin router, driving the slug from `/api/config` instead of the URL; `@checkstack/status-page-frontend` re-exports the `PublicStatusPageView` and the `RendererRemotesProvider` it mounts. The frontend entry fetches `/api/config` first and, when it sees a `publicHost`, dynamically imports only this public bundle; the admin app chunk is never fetched. So a public host downloads a few KB of public code plus shared vendor, and admin code never reaches the visitor's browser.

The bundle itself draws only the content widgets (text, heading, links, image, divider). Every widget that binds a domain resource is drawn by the plugin that owns it: incidents by `incident-frontend`, maintenance by `maintenance-frontend`, and the banner, system health, group status and uptime widgets by `healthcheck-frontend`, exactly like a third-party widget. The published-page response lists exactly the renderer remotes that page needs (each widget type declares a `rendererRemote` - its frontend npm package); the bundle then loads only those, on demand, via Module Federation. The same remotes carry the public detail pages (see below), so a detail page on a custom domain loads the remotes of the page it belongs to before it renders. The set of remotes comes entirely from the page's widget types (operator-controlled, never visitor input), the loaded code is the operator's own installed plugin (trusted, as in the admin app), and its renderers are pure - and even if one tried an RPC, the only data endpoint reachable on this origin is the public read. So third-party widgets render on custom domains without widening the data surface.

### TLS at the edge

Checkstack terminates no TLS itself; an ingress or reverse proxy does, exactly as for the primary domain. For arbitrary customer domains there are two common patterns:

- A wildcard or per-domain certificate managed by your ingress (for example, cert-manager creating a `Certificate` per domain - see the [Kubernetes installation guide](/checkstack/user-guide/installation/kubernetes/) and the [custom-domain how-to](/checkstack/user-guide/guides/serve-a-status-page-on-a-custom-domain/)).
- On-demand TLS at the edge (Caddy `on_demand_tls`, Cloudflare for SaaS), gated by the platform's authorization hook so certificates are minted ONLY for domains an operator has verified:

```text
{
  on_demand_tls {
    # Caddy asks Checkstack before minting a cert for an unknown host.
    ask http://checkstack-backend:3000/.well-known/checkstack/authorize-domain
  }
}

https:// {
  tls {
    on_demand
  }
  reverse_proxy checkstack-backend:3000
}
```

`GET /.well-known/checkstack/authorize-domain?domain=<host>` returns 200 for a verified custom domain (or the primary host) and 404 otherwise, so the edge never provisions a certificate for a domain that is not configured in Checkstack.

### Contributing another public-host surface

Custom-domain routing is a platform mechanism, not status-page-specific. Any plugin can own public hosts by registering a resolver (`{ id, resolve({ host }) }`) on `publicHostResolverExtensionPoint` (in `@checkstack/backend-api`). The platform consults registered resolvers per request and records the registering plugin as the owner of the match; the resolver returns the host's bootstrap hint and the exhaustive list of `/api` paths the surface may call. The platform stays ignorant of the surface and enforces that allow-list.

## Contributing a widget type

A widget has two halves: a backend **type** (config + DTO + how the public data is resolved) and a frontend **renderer** (a pure component that draws the DTO). A plugin contributes both, and the widget then works on every status page.

### Backend: the widget type

Widget types live in an extension-point registry, so any plugin can add one. Declare the type with `defineWidgetType`: it is the only way to build a registration (the extension point accepts nothing else), and it types every handler from the config schema and the DTO schema:

```ts
import {
  defineWidgetType,
  statusWidgetTypeExtensionPoint,
} from "@checkstack/status-page-backend-api";

const latency = defineWidgetType({
  id: "latency",
  label: "Latency",
  description: "p95 latency for a system.",
  category: "Status",
  binding: "system", // an open string: a kind YOUR plugin defines (or "none")
  dtoVersion: 1, // bump when the shape of the public DTO changes
  subscriptionCategory: { id: "latency", label: "Latency alerts", defaultEnabled: false },
  config: new Versioned({ version: 1, schema: LatencyConfigSchema }),
  dtoSchema: LatencyDtoSchema, // the public allow-list
  // `config` is the parsed LatencyConfig in every handler.
  boundResources: (config) => [
    { resourceType: "catalog.system", resourceId: config.systemId },
  ],
  // The return type is checked against LatencyDto.
  resolvePublic: async ({ config, ctx }) => {
    const stats = await ctx.rpcClient.forPlugin(HealthCheckApi).getRunStats({ /* ... */ });
    return { p95: stats.total.p95LatencyMs ?? 0 };
  },
});

env.getExtensionPoint(statusWidgetTypeExtensionPoint).register(latency);
```

`defineWidgetType` parses the stored block config with `config` (migrations and defaults applied) before each handler runs, so handlers never parse it themselves. A config field the schema does not have, or a `resolvePublic` result that is not a `LatencyDto`, is a compile error. `resolvePublic` may read anything via the trusted `ctx.rpcClient`, but must return only `dtoSchema` fields. The service still validates the result against `dtoSchema` at runtime before it leaves the backend, so an extra field fails closed. A widget id is `<namespace>.<id>` and the namespace must be the contributing plugin: registering `healthcheck.x` from another plugin throws. The only exception is the declared alias list `WIDGET_ID_NAMESPACE_ALIASES` in `@checkstack/status-page-common`: the built-ins that existed before their owning plugin contributed them keep the `statuspage.*` namespace (saved page layouts store it), and only the plugins listed there may pass `idNamespace: "statuspage"`. A duplicate widget id throws naming both plugins, and a plugin's widgets leave the registry when it is uninstalled.

The contract is in `@checkstack/status-page-backend-api` (`defineWidgetType`, the extension point, `WidgetResolveContext`, the hooks); `@checkstack/status-page-backend` only owns the registry and the routes.

| Field | Meaning |
| --- | --- |
| `binding` | What the widget binds: `"none"` or any kind your plugin defines. The platform never interprets it; it only echoes it to the builder. |
| `dtoVersion` | Version of the public DTO shape. Every resolved block carries it as `dtoVersion`, so other frontends and custom-domain bundles can branch when the shape changes. Defaults to 1. |
| `subscriptionCategory` | The email-subscriber category the widget feeds (see [subscriptions](#send-time-scoping-is-the-privacy-boundary)). `{ id, label: Text, defaultEnabled?, publicMessage? }`; the stored id is `<pluginId>.<id>`. |
| `resolveSurfacedIds` | Which of the given item ids the block surfaces, by the rule of `resolveDetail`. A page resolves all mentions of its texts at once, so read the ids in one query. |
| `mentionType` + `detailKind` | The cross-entity mention type the widget surfaces and the public detail-page kind a resolved mention links to. Declared by the owning plugin, echoed to the public renderer. |
| `rendererRemote` | The npm package of the frontend plugin that ships a third-party renderer; validated as a package name. |

`ctx` (`WidgetResolveContext`) carries the trusted `rpcClient`, `cache({ key, loader })` (memoization shared by every widget of one resolve), the visitor's `locale`, the resolve's `now`, an optional abort `signal` and the page's `publishedEnvironmentIds`.

The visitors of a published page share one resolve for 5 seconds through the platform cache, so many visits do not multiply the reads. Whether a visitor may see the page is checked on every request, and an edit or a publish shows at once.

### The config schema is the builder and the agent contract

Declare the config schema in your `*-common` package with `field.*` hints (labels, sections, `field.duration` for a time span, `field.number` for a count, `field.resource` for a system or group id). It is the ONE definition of the widget's settings:

- `listWidgetTypes` serves it as `configSchema` (JSON Schema), with `defaultConfig` (the schema's defaults, `schema.parse({})`), `previewFromConfig` (set it for a content widget whose `resolvePublic` returns the config), `exampleConfig` and `resourceFields` (both described below, for agents).
- The builder renders it with the shared form (`DynamicForm`), shows problems inline on the block, and seeds a new block with `defaultConfig`. It does not know any widget id.
- `updateStatusPage` validates every block config against its widget's schema and rejects the layout with every issue at its path (`draftLayout.<i>.config.<field>`, `code: "CONFIG_VALIDATION"`). An unknown widget type is an issue at `draftLayout.<i>.type`.
- The AI propose tool (`statuspage.propose`, see [AI agents](#ai-agents-build-pages-with-statuspagepropose)) applies the same check in its dry run, through the same `validateLayoutConfigs`. A block's `config` is also marked `registryConfig({ registry: statusWidgetConfigRegistry, typeKey: "type" })`, and status-page-backend contributes the validator.

```ts
// latency-common/src/status-page-widget.ts
export const LatencyConfigSchema = z.object({
  systemId: field.resource({ label: "System", type: catalogResourceTypes.system, action: "manage" }),
  windowDays: field
    .duration({ label: "Window", storedAs: "d", min: "1d", max: "30d", integer: true })
    .default(7),
});
```

> [!NOTE]
> A call that clones the schema (`.int()`, `.min()`, `.describe()`, `.trim()`) after a `field.*` builder drops its hints. Put the constraint in the builder (`integer: true`, `min`, `max`) or wrap a constrained schema with `field.ui(...)`.

#### Examples and resource fields for agents

An agent writes a block's `config` from `listWidgetTypes`, so each descriptor also carries:

- `resourceFields`: every config field that holds a resource id, derived from the `field.resource` hints, for example `{ path: "items[].systemId", resourceType: "catalog.system", multiple: false }`. It tells the agent which ids to look up and with which tool.
- `exampleConfig`: a complete example config. Pass `example` to `defineWidgetType` to declare your own (a test should prove your schema accepts it, as `content-widgets.test.ts` does for the built-ins). Without one, the example is derived from the schema: its defaults, a value for each required field, one row for a list of bound resources, and a `<catalog.system id>` placeholder for each id the platform cannot know. The propose dry run rejects a draft that still contains such a placeholder.

```ts
const latency = defineWidgetType({
  id: "latency",
  // ...
  example: { systemId: "<catalog.system id>", windowDays: 7 },
});
```

#### Bespoke editors: editor parts

When a group of keys needs an editor the shared form cannot draw (the event-feed scope tree of the incidents and maintenance widgets), declare an editor part in the owning `*-common` and attach it to the schema. The builder renders the part for its keys and the shared form for the rest; without a contributed renderer the keys fall back to the shared form.

```ts
// *-common: the part (its keys and their schema) and the widget schema using it
export const scopeEditorPart = defineWidgetEditorPart({
  id: "statuspage.event-feed-scope",
  schema: EventFeedScopeSchema.pick({ systemIds: true, groupIds: true }),
});
export const IncidentsConfigSchema = withWidgetEditorParts(
  EventFeedConfigSchema.extend(EventFeedScopeSchema.shape),
  [scopeEditorPart],
);
```

```tsx
// *-frontend: the renderer, typed from the part schema
extensions: [
  defineStatusWidgetEditorPart({
    scope: extensionScope({ plugin: pluginMetadata }),
    id: "event-feed-scope.editor", // minted as "<pluginId>.event-feed-scope.editor"
    part: scopeEditorPart,
    component: EventFeedScopeEditor, // value: { systemIds, groupIds }
  }),
],
```

Widgets built on the shared event feed use `eventFeedWidgetConfigSchema()` from `@checkstack/status-page-common`, which carries the scope part already.

### Resolve in bulk, never per item

A widget renders a PUBLIC page, so every RPC a resolver makes is real external DB load. A resolver that already has a list of ids (systems, incidents, maintenances) MUST fetch their data with ONE bulk call keyed by id, never a per-item fan-out. The owning plugins expose bulk-by-id endpoints for exactly this:

- Health check: `getBulkRunStats({ systemIds, startDate, endDate, environmentIds?, maxBuckets })` returns `{ stats: Record<systemId, RunStats> }` (the `systemHealth` uptime column uses it instead of one `getRunStats` per system). Systems with no runs in the window are omitted. The optional `environmentIds` scopes uptime to a page's published environments.
- Incident: `getBulkIncidentUpdates({ incidentIds })` returns `{ updates: Record<incidentId, IncidentUpdate[]> }` (the incidents widget uses it instead of one `getIncident` per incident just to read `.updates`).
- Maintenance: `getBulkMaintenanceUpdates({ maintenanceIds })` returns `{ updates: Record<maintenanceId, MaintenanceUpdate[]> }` (the maintenance widget's symmetric endpoint).

Each is `POST` (array input), keyed by the resource id, and gated with the `record` filter that matches the single endpoint's read scope - so a team-scoped caller only sees ids they may read, exactly like the sibling `getBulkSystemHealthStatus` / `getBulkIncidentsForSystems`. The update endpoints additionally apply the SAME per-item audience filter as `getIncident` / `getMaintenance`, so a logged-in/internal update (or author identity) never reaches a caller who is not a manager of that item; the public widget re-filters to `public` on top.

### Per-item detail pages: `resolveDetail`

The summary block a widget renders is deliberately lean: an event-feed widget caps each item's update timeline to the block's `maxUpdates` and omits long-form fields (an incident/maintenance `description`). A widget that has a dedicated per-item **detail page** (e.g. `/statuspage/view/<slug>/incident/<id>`) implements the OPTIONAL `resolveDetail` to return that ONE item with ALL its public updates (no cap) and its description:

```ts
resolveDetail: async ({ id, config, ctx }) => {
  const bound = await effectiveScope(config, ctx); // same scope helper as resolvePublic
  if (bound.size === 0) return null;               // fail closed: nothing bound
  // The one item with its FULL update timeline, scope-checked.
  const found = await loadItem({ id, scope: bound });
  if (!found) return null;                         // id not one this config surfaces
  const item: DetailItem = { /* ... all updates, description */ };
  return item;
},
```

The service calls it from `resolvePublishedIncident` / `resolvePublishedMaintenance`: it iterates ONLY the published layout's blocks of the matching widget type and calls each block's `resolveDetail`, so the detail page is gated by the SAME anti-enumeration boundary as the block - `resolveDetail` returns `null` for any id the block's live scope does not surface, and a resolver throw degrades to `null` (never crashes). The returned value is re-validated against the widget's own item DTO shape, so it fails closed exactly like `resolvePublic`. This is the ONLY way a detail page shows more than the block; the block's `maxUpdates` is a display cap, not a security boundary, so the full timeline on the detail page is intentional. Widgets with no detail page omit `resolveDetail`.

### Public detail pages for your own item kind

A widget links to a per-item page by declaring a `detailKind`; the page lives at `/<kind>/<id>` on a custom domain and under the published page's view URL (followed by the kind and the id) in the app. status-page names no kind and renders none itself: the plugin that owns the item kind contributes the page as a filler of `PublicEventDetailSlot` (from `@checkstack/status-page-common`) from its lean public entry, the same remote that carries its widget renderer. `incident-frontend` contributes `incident` and `maintenance-frontend` contributes `maintenance` this way:

```tsx
ext.slot(PublicEventDetailSlot, {
  id: "public-detail.deploy",
  metadata: { kind: "deploy" },
  component: PublicDeployDetail,
});
```

The component receives `{ slug, id, backHref, buildDetailHref }`. It must call only the public status read, like a renderer. An unknown kind shows a neutral "not found" page. The custom-domain bundle names no kind: it renders one generic `/:kind/:id` route, and the detail host loads the renderer remotes of the page's `rendererRemotes` before it looks for a filler (it shows a spinner until they have loaded, never a premature "not found").

Build the page from the public kit (`@checkstack/status-page-frontend/public-kit`): `DetailShell`, `DetailHeading`, `Description`, `LoadingShell`, `ErrorShell`, `NotFoundShell`, `UpdatesTimeline`, `usePublicMentions` and `useDocumentTitle`. The shells take the `slug` of the status page and its address (`backHref`), and draw the owner's logo, name and color around your page in every state. The kit is a separate entry from the plugin's own `index.tsx` on purpose, so your lean remote never pulls in the status-page admin routes.

### Environment scoping

A page can publish only a subset of catalog [environments](/checkstack/user-guide/concepts/environments/) (`publishedEnvironmentIds` on the page; empty/NULL = all environments). The platform stays ignorant of what an environment is: it threads the selected ids onto `WidgetResolveContext.publishedEnvironmentIds` as OPAQUE strings and never interprets them. The SAME context is passed to `resolvePublic`, `resolveScopedSystems`, and `resolveScopedSystemsDetailed`, so what a page shows, offers for subscription, and emails about all agree.

A domain widget contributor (which already imports `catalog-common`) resolves the scope to systems and filters:

```ts
async function envVisibleSystems(ctx: WidgetResolveContext): Promise<Set<string> | null> {
  const envIds = ctx.publishedEnvironmentIds;
  if (!envIds || envIds.length === 0) return null; // all environments -> no filter
  const envs = await ctx.rpcClient
    .forPlugin(CatalogApi)
    .resolveEnvironments({ environmentIds: envIds });
  const set = new Set<string>();
  for (const env of envs) for (const s of env.systemIds) set.add(s);
  return set;
}
```

The health widgets additionally recompute per-environment: when a specific set is published they read the per-environment matrix (`getBulkSystemHealthMatrix`) and roll up only the selected environments, and pass `environmentIds` to `getBulkRunStats` / `getRunStats` so uptime counts only selected-environment runs. Incidents and maintenance have no environment of their own; they are scoped indirectly by intersecting each item's affected systems with the environment-visible set, so a system in several environments makes its items visible on a page publishing ANY of them (the multi-environment caveat).

### Builder scope pickers

The builder's system, group and environment pickers do not call the catalog. `status-page-common` defines `StatusPageScopeSourceSlot`; a contributor supplies a `loadScopeOptions` loader that returns any of `systems`, `groups` (with their `systemIds`) and `environments`, read as the signed-in user. The builder concatenates every contribution. The catalog is the contributor today:

```tsx
ext.metadata(StatusPageScopeSourceSlot, {
  id: "status-page-scope-source", // becomes "catalog.status-page-scope-source"
  metadata: {
    loadScopeOptions: async ({ rpcApi }) => {
      const catalog = rpcApi.forPlugin(CatalogApi);
      const { systems } = await catalog.listSystems({});
      return { systems: systems.map((s) => ({ id: s.id, name: s.name })) };
    },
  },
}),
```

### Frontend: the renderer

Contribute the renderer from your frontend plugin with `defineStatusWidgetRenderer` (in `@checkstack/status-page-common`), keyed by the same qualified widget-type id. It lands in your plugin's `extensions[]` and is collected through the plugin registry - no extra lifecycle. Pass the SAME `dtoSchema` the backend type declares (keep it in your `*-common` package): the renderer is typed from it, and the wrapper parses the incoming data first and draws nothing when it does not match, so the component never narrows `data` itself:

```tsx
import { createFrontendPlugin, extensionScope } from "@checkstack/frontend-api";
import {
  defineStatusWidgetRenderer,
  type StatusWidgetRendererProps,
} from "@checkstack/status-page-common";
import {
  pluginMetadata,
  LatencyDtoSchema,
  type LatencyDto,
} from "@acme/myplugin-common";

const LatencyRenderer: React.FC<StatusWidgetRendererProps<LatencyDto>> = ({
  data,
}) => <span>{data.p95} ms</span>;

export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    defineStatusWidgetRenderer({
      scope: extensionScope({ plugin: pluginMetadata }),
      id: "latency", // same local id as the backend type -> "myplugin.latency"
      dtoSchema: LatencyDtoSchema,
      component: LatencyRenderer,
    }),
  ],
});
```

A component written for a different DTO than `dtoSchema` produces does not compile. `statusWidgetRenderer({ dtoSchema, component })` is the same wrapper without the slot registration, for renderer maps such as the built-ins.

Pass the LOCAL id and your plugin's `extensionScope`; the qualified id (`${pluginId}.latency`) is computed for you, exactly like the backend `register`, so the renderer always matches the block type. The status-page frontend resolves each block's renderer by that id, merging its own content renderers with plugin-contributed ones (the content widgets win on a clash). A block whose type has no registered renderer simply does not draw.

A widget that is persisted under the `statuspage.*` namespace (the ones that existed before their owning plugin contributed them: incidents, maintenance, banner, system health, group status, uptime) passes the same `idNamespace` the backend registration passes, so stored layouts keep working:

```tsx
defineStatusWidgetRenderer({
  scope: extensionScope({ plugin: pluginMetadata }),
  idNamespace: "statuspage", // only plugins on WIDGET_ID_NAMESPACE_ALIASES; others throw
  id: "incidents",
  dtoSchema: IncidentsDtoSchema,
  component: IncidentsRenderer,
});
```

`defineStatusWidgetRenderer` throws for a plugin that is not on that alias list, so a plugin can neither squat nor shadow another plugin's widget renderer.

The host hands the renderer two optional props next to `data` and `label`: `resolveMention` (resolves a `#` mention in authored markdown to a public href, or `undefined` for plain text) and `buildDetailHref` (the href of an item's detail page, or `undefined` when linking is unavailable, as in the builder preview). They are props rather than React contexts because the renderer ships in its own lean remote, which does not share the status-page bundle's contexts.

> [!IMPORTANT]
> A renderer MUST be a PURE, prop-only component: it receives the resolved DTO and has no RPC client or `fetch`. That is what keeps third-party widgets unable to leak - a renderer can only draw the DTO it is handed.

Plugin-contributed renderers load on the admin builder preview. The public status page - whether on a **custom domain** OR the same-origin **`/statuspage/view/<slug>`** path - is rendered by the lean public bundle, which loads NO plugins; it loads a widget's renderer on demand as a Module Federation remote. Declare the renderer's frontend package as `rendererRemote` on the backend widget type so the page knows which remote to fetch:

```ts
const latency = defineWidgetType({
  id: "latency",
  /* ... */
  rendererRemote: "@acme/widgets-frontend",
});
```

The content widgets omit `rendererRemote` (they are bundled into the public bundle); every other widget names the package that draws it. A `rendererRemote` package MUST actually be built and SERVED as a remote:

- A **third-party** installed plugin already is (its `dist/` ships an `mf-manifest.json` and is served from `runtime_plugins/`).
- A **core** frontend plugin (bundled into the admin app, not a remote by default) must OPT IN with `"checkstack": { "type": "frontend", "publicRemote": true }` in its `package.json`. That gives it a federation `vite.config.ts` (exposing a LEAN `./plugin` entry, `src/public-plugin.tsx`, that contributes ONLY the renderer and detail page, sharing `react` + `@checkstack/frontend-api` with the host), a `build` script, and a row in the `plugins` table so `/assets/plugins/<name>/*` serves its `dist/`. `bun run build:public-remotes` builds every such plugin (wired into the Docker build and e2e), keyed off the SAME `publicRemote` marker the backend discovery uses, so the built set and the served set cannot drift. Without this the public bundle's `loadRemote` 404s and the widget renders nothing. Keep the renderer extensions in one list that both `index.tsx` (the admin builder preview) and `public-plugin.tsx` spread into `extensions`, as `incident-frontend`, `maintenance-frontend` and `healthcheck-frontend` do. Each such package also needs a `COPY --from=builder /app/<dir>/dist ./<dir>/dist` line in the `Dockerfile` and its `<dir>/dist` in the CI build upload; `scripts/public-renderer-remotes.test.ts` fails when any link of that chain is missing.

See [Custom domains](#a-separate-public-bundle) for how the bundle loads remotes securely.

### Rendering operator-authored markdown

Anything an operator typed - an incident or maintenance description, an update
message in the history timeline, a Text widget - is markdown, and it MUST render
through `MarkdownBlock` from `@checkstack/ui`, never the inline `Markdown`:

```tsx
<MarkdownBlock
  size="sm"
  className="text-foreground"
  resolveMention={resolveMention}
>
  {update.message}
</MarkdownBlock>
```

The inline `Markdown` maps every paragraph to a `<span>` and registers no
heading, list, blockquote, or table renderers. On a public page that reads as
"markdown is not rendered at all", and because its output is inline it also
drags whatever label sits above it onto the same line. `MarkdownBlock` emits
real block elements and runs the same remark/rehype chain and sanitizer as the
editor preview, so what the author previewed is what a visitor sees. Reserve
the inline `Markdown` for genuinely inline spots - a one-line summary inside a
table cell or a pill - where a block element would break the layout.

Pass `resolveMention` so `#` references resolve to the items THIS page
publishes; omitting it renders the label as plain text, which is the safe
default. See [Mentions](/checkstack/developer-guide/frontend/mentions/).

The incident/maintenance history timeline itself is one shared component
(`UpdatesTimeline` in the public kit of `status-page-frontend`), used by both
the event widgets and the public detail pages, so the two surfaces cannot drift
apart again. Each owning plugin passes its own status mapping (the color and
label of an update's `statusChange`) as the `status` presenter.

Its rail dot shows the status the event was IN at each entry, not just at the
entries that changed something. Updates arrive newest-first, so an update that
changes no status inherits the nearest change at or before it - never a NEWER
one, which would claim an incident was already resolved while it was still
being investigated. Only an entry older than every change in the published
window (the widget caps how many updates it emits) falls back to
`fallbackStatus`, which callers set to the event's own status: an incident's
severity, a maintenance's status, per the "at most one colored dimension per
row" rule on `StatusBadge`.

The carry-forward itself is `resolveEffectiveStatuses` in `@checkstack/ui`,
shared with the in-app `StatusUpdateTimeline`:

```ts
resolveEffectiveStatuses(["monitoring", undefined, "identified"]);
// -> ["monitoring", "identified", "identified"]
```

The in-app timeline hands each dot the same answer as `renderDot`'s third
argument, because a caller holding a single update cannot derive it:

```tsx
<StatusUpdateTimeline
  updates={updates}
  renderStatusBadge={(status) => <StatusBadge status={statusFor(status)} />}
  renderDot={(_update, _index, statusInEffect) => (
    <TimelineDot
      className={statusKindStyles[statusFor(statusInEffect ?? currentStatus)].fill}
    />
  )}
/>
```

## Anonymous email subscriptions

A page can opt in to anonymous EMAIL subscriptions (off by default). A visitor enters an address on the public page; the flow is double opt-in (a verification link), rate-limited per page, and every email carries a one-click unsubscribe token. `subscribeToStatusPage` resolves to the same `{ ok: true }` whether or not the page or the address exists, so it can never enumerate pages or subscribers. Its only other answer, `{ ok: false, reason: "tryLater" }`, means the page reached its hourly limit, and it is given before the address is looked up.

While the anonymous role does not hold `statuspage.published.read`, nothing is mailed to subscribers. Unsubscribing needs no rule, only the token of the link, so leaving stays possible.

The links in the mails open the status page with `?verify=<token>` or `?unsubscribe=<token>`. The page sends the token once, says at its top what came of it, and takes the token out of the address. Both procedures answer:

```ts
type SubscriptionLinkResult =
  | { ok: true }
  | { ok: false; reason: "unknown" } // a used, replaced or wrong link
  | { ok: false; reason: "closed" }; // the page no longer takes subscribers
```

> [!IMPORTANT]
> Only `{ ok: true }` is a success. A request that fails, or a link the server does not know, must never be answered with a thank-you: the visitor would wait for mails that do not come.

### Send-time scoping is the privacy boundary

Fan-out (`SubscriberService.notifyForSystems`) is driven by the notification platform's external-audience sink (`NotificationAudienceEvent`), which carries the affected `resourceIds` of the type the sink registered with (`resourceType`; the status page registers its declared parent type, `statusPageParentResource` in `@checkstack/status-page-common`, so these are system ids), the source `sourcePluginId`, and - for a per-environment health transition - the `originEnvironmentId` it happened in. For each published, public, email-enabled page, the fan-out asks every scoping widget for its CURRENT effective system scope via the widget's own `resolveScopedSystems` - the SAME live expansion the widget renders from - so a page can never email about a system it does not surface. status-page-backend never imports the catalog; the owning domain plugin supplies the expansion.

The page's scope says nothing about the text or the record itself, so the notifying plugin decides that: `notifyFollowers` takes an `externalBody`, the body for readers without an account. Omitted, they get the same `body`; `null` skips every audience sink. Incidents and maintenances pass `null` for a private record (and when its privacy cannot be read) and for a signed-in-only note, and leave the text out when such an update changed the status.

The notification platform does not call the sink at all when the notification is about a team-private object of another type (a private incident on a visible system). When it cannot find out what is private, the sink counts as failed.

The sink only queues a job, so whoever changed the incident does not wait for the mails. That job finds the recipients and queues one mail job per subscriber row, which is retried on its own. `status_page_sent_mails` remembers who got which `deliveryKey` (with the system id added when a `publicMessage` makes one mail per system), so a job that runs again mails nobody twice.

Two further gates make delivery reflect exactly what the author placed on the page:

- **Per-category.** Only widgets whose `subscriptionCategory` matches the notification contribute to the surfaced set. A category is declared by the plugin that owns the notifications and stored qualified (`incident.incident`, `maintenance.maintenance`, `healthcheck.health`); a notification belongs to the category its source plugin (`sourcePluginId`) declared, so the platform keeps no source-to-category table. A health status change reaches a page only through a HEALTH widget that shows the affected system, an incident only through an incident widget, and so on - so a page that lists a system's incidents but never its health does NOT email health subscribers about it. A source without a category (no widget of its plugin declares one, such as anomalies or SLOs) emails nobody. The public page offers exactly the categories its own blocks feed (`subscriptionCategories` on the published page).
- **Per-environment origin.** When the notification carries an `originEnvironmentId`, a page publishing a SPECIFIC environment set is skipped unless it publishes that environment - so a `development` failure never reaches a prod-only page's subscribers, even for a system also shown in prod. A page publishing ALL environments, and any env-less source (incident, maintenance, whole-system health rollup), skip this gate. This is stricter than the display-time [multi-environment caveat](#environment-scoping): a system in several environments is SHOWN on a page publishing any of them, but its per-environment health only EMAILS the pages that publish the environment the change occurred in.

### What an email says

A notification is written for signed-in people. An incident update is meant for the public as it is, but a health notification names the check, the environment and the failure, which the page never shows. A plugin whose texts are not public declares `publicMessage` on its `subscriptionCategory`:

```ts
subscriptionCategory: {
  id: "health",
  label: "Status changes",
  defaultEnabled: false,
  publicMessage: ({ systemName, status }) => ({
    title: `${systemName} is ${status}`,
    body: `**${systemName}** is ${status}.`,
  }),
},
```

`systemName` is the system's public name on that page and `status` is what the notification reports for it (`healthy`, `degraded` or `unhealthy`). The title, body and link of the notification are then not used: the link goes to the public page. A system without a reported status sends nothing. Each affected system the subscriber follows is one email.

### Granular subscriptions: categories + systems

A subscription is scoped along two axes, both stored on the subscriber row (`categories text[]`, `system_ids text[]`):

- **Categories** - the qualified ids the widgets of the page declare: `incident.incident`, `maintenance.maintenance`, `healthcheck.health`. A notification belongs to the category its source plugin declared. A subscriber only receives its opted-in categories.
- **Systems** - a subset of the systems the page surfaces, or all of them. The public read returns the page's `subscribableSystems` (id + public name), resolved from the same live scope source the fan-out uses, so the picker can never offer a hidden system.

A deleted system leaves every subscriber filter: status-page subscribes to the durable `core.resource.deleted` hook (work-queue, once per cluster) and `SubscriberService.removeSystemReferences` strips the id. An empty `system_ids` means ALL systems, so a subscriber whose filter named ONLY the deleted system is deleted (an unsubscribe) instead of being widened to every system; one that also named other systems keeps just those. A forward-only migration cleans the ids that dangled before.

Defaults for a NEW subscription are all systems and every category whose `defaultEnabled` is not `false` (health is off). A NULL `categories` or NULL `system_ids` means everything.

`subscribe()` CLAMPS its input: invalid categories are dropped (falling back to the defaults), and `systemIds` are filtered to the page's currently-surfaced systems (an all-invalid list falls back to "all systems"). Nothing is ever rejected or reflected back, so the constant, non-enumerable response holds. Subscribing an address that is already active changes nothing at once: the new scope is stored next to the old one (`scope_change_*`) and takes effect when the link mailed to the address is opened, also on a page that does not require verification.

## Which status pages show a system

`statuspage.listSystemReferences({ systemId })` answers the reverse question: which status pages show this system, under which public label, and is the page published. The system hub uses it to say how far an outage reaches the public ("1 status page component").

```ts
const { pages } = await statusPageClient.listSystemReferences({ systemId });
// [{ id, name, slug, published, components: [{ widgetType, label }] }]
```

- **Resolved by the owning widget.** Each block goes through its widget type's `resolveScopedSystemsDetailed` (or `resolveScopedSystems`), the same live scope the page renders and emails from, so catalog groups are expanded by the domain widget and status-page-backend still imports no catalog package. A widget without a scope resolver shows no system; a resolver error drops only that block.
- **Which layout counts.** A published page reports its published snapshot (what visitors see). An unpublished page reports its draft, with `published: false`. Draft-only edits of a published page are not reported until they are published.
- **Access.** `authenticated` with `statuspage.page.read`; the `listFilter` read scope keeps only pages the caller can read, so a team-scoped caller never learns about another team's page.
- **Caching.** The scan builds one page -> component -> systems index, cached on the shared platform cache under `statuspage:system-refs:index` (60 s TTL). Every page create, update, publish, unpublish and delete invalidates that key, and with a distributed cache backend every pod sees the delete at once. The TTL only bounds staleness from changes this plugin does not see (a group gaining a member, a system renamed).

## AI agents: build pages with statuspage.propose

An agent (the chat assistant or an MCP client) creates and edits status pages through one hand-authored tool, `statuspage.propose`, registered by status-page-backend. `createStatusPage` and `updateStatusPage` declare `ai: { handTool: statusPageAiTools.propose }`, so their names resolve to it and no generated create/update tool exists.

The chain is discover, draft, propose:

1. `statuspage.listWidgetTypes` lists the widget types on this instance with `configSchema`, `exampleConfig` and `resourceFields`.
2. The agent looks up each resource id (systems and groups) with the catalog tools and replaces every `<type id>` placeholder.
3. `statuspage.propose` takes the whole draft: `title` and `slug` for a new page, or `statusPageId` to edit one, plus any of `description`, `draftLayout`, `publishedEnvironmentIds` and the other page fields.

The dry run validates the WHOLE draft before the user sees a confirm card, and returns every issue at once, each with a `path` and a fix:

- a missing `title` or `slug` on create, and a slug another page already uses;
- an unknown widget type, a config the widget's schema rejects, and an unreplaced id placeholder (the same `validateLayoutConfigs` rule `updateStatusPage` enforces).

For an edit the preview carries a before -> after `diff` of the page fields and the layout (`draftLayout.<blockId>.config.<field>`, `draftLayout.order`). Apply calls `createStatusPage` / `updateStatusPage` through the user-scoped client, so authorization is identical to the builder: the tool needs the status page manage rule globally or a team grant (`teamGate` derived from `updateStatusPage`). The tool never publishes; `publishStatusPage` stays a separate, deliberate step.

```json
{
  "title": "Acme status",
  "slug": "acme",
  "draftLayout": [
    { "id": "banner", "type": "statuspage.banner", "config": { "systemIds": ["8c1e..."] } }
  ]
}
```

The guidance section `statuspage.pages` ("Building status pages") describes the chain, best practices and common mistakes; agents read it with `ai_getGuidance`.

## Hooks and lifecycle events

- `statuspage.page.published` (version 1): a page was published. Carries the exposed resources, who published and when.
- `statuspage.system-references.announced` (version 1): a page write changed which systems the status pages show. Carries the page id and every system the page showed before or shows now. It was `statuspage.systemReferences.announced` before 1.0; the old id stays in `legacyIds`, so queued deliveries still reach the same consumers.
- `core.resource.created|updated|deleted` for `statusPageResourceTypes.page`, emitted by `StatusPageService` after every committed write (RPC and AI apply both go through it). Publish and unpublish report `changedFields` `publishedLayout` and `publishedAt`; a custom-domain change (set, verify, remove) reports `customDomain`; an edit reports the fields sent. A failed write, an empty edit and the delete of a missing page emit nothing.
