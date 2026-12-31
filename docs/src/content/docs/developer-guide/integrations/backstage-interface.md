---
title: "Backstage interface"
description: "The frozen contract a Backstage plugin builds against: widget procedures, the layout schema, annotations, OAuth registration and import config."
---

This page is the frozen interface between Checkstack and a Backstage plugin. Checkstack and the Backstage plugin build against this one contract. The host pins the widget JSON Schema by its sha256, so the two sides agree on exactly one vocabulary.

Two packages carry the interface on the Checkstack side:

- `@checkstack/embed-common` (platform): the versioned widget layout schema, the widget declaration and DTO, the read procedures and their access rules.
- `@checkstack/backstage-common` (domain): the Backstage-specific glue, the annotations, the entity-ref and source-ref formats, the OAuth registration constants, the import provider config and the link provenance plus rejected list.

## Widget read procedures

Three procedures resolve a widget AS the viewer. They live in `embedContract` (`@checkstack/embed-common`) and are served under `/api/embed/v1/`.

| Procedure | Input | Output |
| --- | --- | --- |
| `listWidgets` | `{ surface, entityRef?, environment }` | `WidgetDescriptor[]` |
| `resolveWidgetData` | `{ widgetId, entityRef, environment, filter? }` | `WidgetDataEnvelope` |
| `resolveEntityLinks` | `{ entityRefs, environment }` | `EntityLink[]` |

`surface` is `entity-section`, `entity-card` or `home`. `environment` defaults to `production` and falls back to the worst environment when unknown. Every widget DTO carries `dtoVersion` (the version of the widget's payload shape), `freshAt` (an ISO 8601 timestamp) and `openUrl` (a deep link back to Checkstack), so a host can always show "updated N ago" and "Open in Checkstack".

A `home` widget is not entity-scoped. The Backstage host resolves it against the viewer's own Backstage user entity ref (`user:<namespace>/<name>`), but the Checkstack provider ignores that ref for the home surface and resolves "my systems" from the viewer's Checkstack identity: the systems their teams own or edit (a manage-level grant), plus the systems they follow (directly or through a followed group), intersected with what they can read. A viewer with no such system sees the widget's denied/empty state, never another user's data.

## Instance-scope widgets

A widget declares an optional `scope`. Absent (or `viewer`) means the semantics above: the systems an entity links to, or "my systems" on the home surface. `scope: "instance"` marks a widget that covers every system the viewer may read, which is what an overview page needs. Instance widgets live on the `home` surface, so a Checkstack release that predates them simply does not list them in `listWidgets`.

A widget whose data belongs to no system, such as the saved dashboards list, is viewer-scoped (`viewerScoped: true`). No system is checked: any signed-in user or application gets what it may read, also without a linked system.

`resolveWidgetData` takes an optional `filter` that only applies to instance-scope widgets and only narrows what the viewer may already read:

| Field | Effect |
| --- | --- |
| `groupId` | Only the systems that belong to this catalog group. |
| `mineOnly` | Only the viewer's own systems (their teams' and the ones they follow). |

The provider answers an instance widget with `subjects`: every subject the caller may read (`readable: true`, read through the caller's own catalog access, so a global rule and a team grant both work), with the filter-narrowed subset flagged `bound: true`. The pure `decideInstanceWidgetAccess` function then decides:

- A caller who may read no system at all is denied, never shown an empty widget. A service principal has no viewer scope, so it is denied too.
- A filter that matches nothing is an honest empty result, not a denial.
- The widget only ever resolves over the intersection of the filtered and readable ids, capped at `INSTANCE_SYSTEM_CAP` (2000) systems. When the cap or the widget's own row cap cuts the data, the envelope sets `truncated`.

```ts
import { decideInstanceWidgetAccess } from "@checkstack/embed-common";

decideInstanceWidgetAccess({
  readableSystemIds: ["sys_b"],
  filteredSystemIds: ["sys_a", "sys_b"],
});
// { allowed: true, systemIds: ["sys_b"], truncatedSystems: false }
```

A widget is declared with `defineEmbedWidget` from `@checkstack/embed-backend-api`. Its `id` must be qualified by the contributing plugin (`<pluginId>.<id>`; a plugin cannot register into another plugin's namespace and a duplicate throws naming both plugins), `title` and `description` are `Text` (translatable), `dataSource` is optional provenance whose `procedure` must belong to the same plugin, and `dtoVersion` (default 1) is the version of the payload shape: the envelope carries it as `dtoVersion`, so a host such as Backstage can branch when a widget's shape changes. `resolve` receives the viewer's `locale`, an abort `signal` and the `principal` next to the clients and subject ids.

A widget author sets `scope: "instance"` in `defineEmbedWidget` and may pass `isTruncated(data)` to flag a capped list. Read every domain procedure with `context.systemIds` in chunks of the procedure's input maximum (`chunkIds` from `@checkstack/embed-backend-api`), never once per system.

Authorization follows [Teams and resource-level access control](/checkstack/developer-guide/backend/teams/). `listWidgets` is gated by the `embed.widget.read` rule with the `type` mode; `resolveEntityLinks` uses the `listFilter` mode, so suggestions are scoped to what the caller can read before the result is capped. `resolveWidgetData` is handler-enforced: a Backstage entity ref is not a Checkstack system id, so no declarative mode can name the resolved system. The handler resolves the ref to systems and filters them through the pure `decideWidgetDataAccess` function, which is pinned per principal kind by a behavioral test.

```ts
import {
  decideWidgetDataAccess,
  widgetDataEnvelopeSchema,
  type WidgetDeclaration,
} from "@checkstack/embed-common";

const decision = decideWidgetDataAccess({
  widgetSystemIds: ["sys_a", "sys_b"],
  readableSystemIds: ["sys_b"],
});
// { allowed: true, systemIds: ["sys_b"], hiddenCount: 1 }
```

### Every widget reads as the viewer

A widget's `resolve` receives two RPC clients in its context. `rpcClient` is the trusted SERVICE client; `userClient` is the viewer's own client, built from the request's auth headers. A service principal is exempt from every per-record read filter, so a widget that read record data with it showed a viewer things Checkstack's own UI hides from them. Every widget therefore reads through `context.userClient`, and passes `context.systemIds` only to narrow what that read already allows. The owning plugin's own filter then applies exactly as in the UI: a team-private incident or maintenance window, a problem kind the viewer may not read, a health check the viewer holds no grant on, a dashboard they cannot open. A viewer a plugin denies outright (for example one without the anomaly read rule) gets a 403 for that widget, never an empty one.

The guard test `core/embed-backend/src/widget-clients.guard.test.ts` fails when any `embed-widget.ts` touches `context.rpcClient`. Names of systems come from `context.systemNames`, filled by the entity-link provider from the viewer's own catalog read, so a widget names systems without importing the catalog.

### Environment

`resolveWidgetData` takes the `environment` NAME (default `production`). For an instance widget the entity-link provider resolves it against the catalog: a system that is not attached to that environment is left out of every instance widget, and `context.environmentId` carries the id. Health status and the fleet counts combine the open issues the viewer may read (incidents, maintenances, ...) with the health of the checks, by the same rule as the Systems list. They then read the environment's own slice of the health matrix (a system with no run there reads as "No data"), problems and anomalies are narrowed to the environment, and incidents, maintenance windows and SLO objectives have no environment of their own, so they are narrowed only by which systems the environment holds. An instance with no environment of that name is not narrowed, and the health widgets then read the cross-environment rollup. The environment is combined with `groupId` and `mineOnly` as an intersection, and it can only narrow what the viewer may read.

### Maintenance status

A maintenance window's stored status is flipped by a background job, so a window whose start has passed can still read `scheduled`. The maintenance widgets derive the status from the window: in progress while `startAt <= now <= endAt` and the window was not completed or canceled, scheduled before the start, and not listed after the end even if the job has not closed it yet.

## The widget layout schema

A widget is data, not code. Its layout is a JSON tree of layout primitives (`stack`, `row`, `columns`, `grid`, `section`, `divider`) and elements (`stat`, `bigNumber`, `badge`, `statusDot`, `icon`, `text`, `keyValue`, `list`, `table`, `progress`, `sparkline`, `timeSeries`, `bar`, `heatStrip`, `link`). There is no raw CSS, HTML or JS, and no color literal: every visual choice is a semantic token (`tone`, `accent`, `emphasis`, `size`, `density`), which the host maps to its own theme.

The vocabulary is versioned (`WIDGET_LAYOUT_VERSION`). It is published as a JSON Schema and pinned by a sha256, so a host copies the bytes once and a change is an explicit, versioned bump:

```text
Path:  /api/embed/v1/schemas/widget-layout.v1.json
File:  core/embed-common/generated/widget-layout.v1.schema.json
sha256 8a9d47d5052970cb3927c522f32fa0b81f6993056c3c9d634b4822e69bad0811
```

Regenerate it with `bun run generate:embed-schema`; `bun run generate:embed-schema:check` fails when the committed schema or hash drifts. A layout is bounded: `WIDGET_LAYOUT_LIMITS` caps depth, total nodes, children and columns, and `WIDGET_DATA_LIMITS` caps text, markdown, arrays and URLs. Link and `openUrl` values must use an allow-listed scheme (`https:`, `http:`, `mailto:`, or a root-relative path); `javascript:`, `data:` and `vbscript:` are rejected before the value leaves Checkstack.

## Annotations

A Backstage catalog entity links to Checkstack through two annotations. A catalog processor reads them without making an external call, per Backstage's processor rules.

| Annotation | Meaning |
| --- | --- |
| `checkstack.dev/system-id` | The Checkstack system the entity belongs to. |
| `checkstack.dev/import` | `"true"` makes Checkstack create and own a system for the entity. |

## Entity refs and source refs

A Backstage entity ref is `kind:namespace/name`, for example `component:default/payments-api`. `parseBackstageEntityRef` parses it and `formatBackstageEntityRef` renders it back. The import provider derives a source-agnostic provenance identity, `backstage:namespace/kind/name`, which never collides with a Git provider's provenance.

```ts
import {
  parseBackstageEntityRef,
  backstageSourceRef,
} from "@checkstack/backstage-common";

const ref = parseBackstageEntityRef({ ref: "component:default/payments-api" });
// { kind: "component", namespace: "default", name: "payments-api" }
const sourceRef = ref ? backstageSourceRef({ ref }) : undefined;
// "backstage:default/component/payments-api"
```

## OAuth registration

The Backstage backend registers itself once via Checkstack's Dynamic Client Registration (DCR) as a confidential client (`client_secret_basic`), stores the credentials encrypted in its own shared database, and falls back to a pre-registered static client when DCR is off. The viewer then authorizes with an authorization-code plus PKCE flow and per-user consent; the per-user tokens are held server-side by the Backstage backend.

| Constant | Value |
| --- | --- |
| Registration method | `dynamic_client_registration` |
| DCR endpoint | `/api/auth/oauth2/register` |
| Redirect path | `/api/checkstack/oauth/callback` |
| Scopes | `openid offline_access checkstack:read checkstack:write:none` |

The write-level scope is the platform's read-only `none` scope. When the Backstage administrator allows link management or scaffolder actions, `checkstack:level:safe` (and `checkstack:level:all` for the scaffolder's delete actions) replaces it, together with exactly the rules those features need. The connection never asks for `checkstack:write`, which stands for every rule.

## Import provider config

A `backstage` import provider reads a Backstage catalog as a read-only service account and creates Checkstack systems for entities annotated `checkstack.dev/import: "true"`, limited by a namespace and kind allow-list. The allow-list and the team defaults persist as the provider's JSON config. The catalog token (`authToken`) is not part of that JSON: it is stored encrypted, in the token column every GitOps provider has.

```ts
import { backstageImportConfigSchema } from "@checkstack/backstage-common";

const config = backstageImportConfigSchema.parse({
  catalogUrl: "https://backstage.example.com",
  authToken: "<catalog service-account token>",
  namespaces: ["default"],
  kinds: ["component"],
});
// createTeamPerOwnerGroup defaults to true; syncIntervalSeconds to 300.
```

## Link provenance and the rejected list

A component-to-system link has a provenance of `annotation`, `imported` or `suggestion`. A suggestion is never applied automatically. A rejected annotation link is recorded in a persisted, audited rejected list and checked with `isAnnotationLinkIgnored` before an annotation link is re-applied, so a rejected claim does not silently re-appear on the next catalog sync. The review calls this action "Reject link" everywhere a person reads it (UI, procedure docs, AI tools).

An annotation link also carries the link's readable source, so a host can show "Linked to Payments API by annotation in catalog-info.yaml in acme/payments" instead of a raw `url:` location. `EntityLink.source` is that human text; `EntityLink.sourceUrl` is the browsable URL when the location is a URL. Both are absent for a suggestion, which has no source.

## Default widgets

Domain plugins contribute a default widget per host surface through `widgetExtensionPoint`. Each is a distinct design and reads only the derived, per-viewer data; a widget whose data the viewer cannot read is omitted, and an error stays an error.

| Surface | Widget | Owning plugin |
| --- | --- | --- |
| `entity-section` | Health (the linked system's status and its checks summary) | healthcheck |
| `entity-section` | Health checks (each check's human result and last run) | healthcheck |
| `entity-section` | Open problems | problems |
| `entity-section` | Incidents | incident |
| `entity-section` | Maintenance | maintenance |
| `entity-section` | SLO budget | slo |
| `entity-section` | Check history: each check's recent runs, oldest first, at most 30 runs and 20 checks (`healthcheck.checkHistory`) | healthcheck |
| `entity-section` | SLO burn: burn rate, trend and a plain label per objective, at most 10 (`slo.burn`) | slo |
| `entity-card` | Health (the linked system's status and checks summary) | healthcheck |
| `home` | Open problems | problems |
| `home` | My systems | catalog |
| `home` | Upcoming maintenance | maintenance |
| `home` | SLO budget | slo |
| `home` | Recent runs | healthcheck |
| `home` (instance) | Fleet health: counts by status (`healthcheck.fleetHealth`) | healthcheck |
| `home` (instance) | Systems with status, worst first (`healthcheck.systemsOverview`) | healthcheck |
| `home` (instance) | Open problems with their system names, plus instance-level problems tied to no system (`problems.openOverview`) | problems |
| `home` (instance) | Active anomalies (`anomaly.activeOverview`) | anomaly |
| `home` (instance) | Active incidents (`incident.activeOverview`) | incident |
| `home` (instance) | Maintenance in progress and planned (`maintenance.overview`) | maintenance |
| `home` (instance) | SLO budgets, tightest first (`slo.budgetOverview`) | slo |
| `entity-section` | Anomalies (`anomaly.activeSection`) | anomaly |

Every widget DTO carries human labels, never a raw enum or boolean: an incident's lifecycle is "Investigating", a maintenance window's status is "In progress", an SLO budget is "Breaching" or "Within budget". The one time a widget shows is a machine instant the host formats (`relative-time`), never an ISO string rendered as text.


## Linking procedures

`@checkstack/backstage-backend` serves the `backstageContract` (`@checkstack/backstage-common`): the Backstage backend reports an annotation link, and a system manager reviews, rejects, restores or accepts a link. These are the Checkstack side of the glue, distinct from the frozen read procedures above.

| Procedure | Input | Output | Gate |
| --- | --- | --- | --- |
| `reportEntityLink` | `{ entityRef, systemId, location }` | `{ stored }` | service caller |
| `listLinkReview` | `{}` | `LinkReview` | `catalog.system.read` (`listFilter`) |
| `rejectEntityLink` | `{ entityRef, systemId, reason? }` | `{ ignored }` | `catalog.system.manage` |
| `restoreEntityLink` | `{ entityRef, systemId }` | `{ restored }` | `catalog.system.manage` |
| `acceptSuggestedLink` | `{ entityRef, systemId, location }` | `EntityLinkClaim` | `catalog.system.manage` |
| `getLinkReviewEntry` | `{ entityRef, systemId }` | `EntityLinkClaim \| null` | `catalog.system.read` |

Reporting a link is idempotent and never un-rejects a rejected one. `listLinkReview` returns the annotation claims, the name suggestions and the rejected list, all scoped to the systems the caller may read (the `listFilter` mode). Suggestions are never applied automatically.

## The entity-link provider

The embed platform owns `embed.resolveEntityLinks` and stays ignorant of Backstage. A host contributes an `EntityLinkProvider` through `entityLinkProviderExtensionPoint` (`@checkstack/embed-backend-api`); `@checkstack/backstage-backend` is the Backstage provider. It reads the caller's readable systems AS the caller (a user-scoped RPC client, so the platform never imports `@checkstack/catalog-common`), then turns the stored links plus name suggestions into links scoped per viewer.

The provider answers with `subjects`, the generic `{ type, id, name?, bound, readable }` list `resolveWidgetData` needs: a ref that links to a subject the caller cannot read is still `bound` (so the platform can tell "not linked" from "no readable subject"), but only the readable subjects appear in the widget data. `type` is the qualified resource type (`catalog.system` for Backstage); the platform never interprets it. The provider also builds the "Open in Checkstack" link with `openUrl({ subject })`, which is async and returns `{ url }`. Its `id` is qualified with the contributing plugin, so two plugins can both ship a provider named `default`.

For an instance-scope widget the provider resolves every system the caller may read from the catalog (the procedure filters by the caller's own global rule or team grants) and applies the `filter`: `groupId` intersects with the group's members, `mineOnly` intersects with the viewer's owned, edited and followed systems. A filter can only narrow; a group the caller cannot see matches nothing.
