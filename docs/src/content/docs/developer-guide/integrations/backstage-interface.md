---
title: "Backstage interface"
description: "The frozen Checkstack contract a Backstage plugin builds against: widget procedures, the widget layout schema, annotations, OAuth registration and import config."
---

This page is the frozen interface between Checkstack and a Backstage plugin. It was committed first (phase P1-freeze) so the Checkstack work and the Backstage plugin can proceed in parallel against one stable contract. The host pins the widget JSON Schema by its sha256, so the two sides agree on exactly one vocabulary.

Two packages carry the interface on the Checkstack side:

- `@checkstack/embed-common` (platform): the versioned widget layout schema, the widget declaration and DTO, the read procedures and their access rules.
- `@checkstack/backstage-common` (domain): the Backstage-specific glue, the annotations, the entity-ref and source-ref formats, the OAuth registration constants, the import provider config and the link provenance plus rejected list.

## Widget read procedures

Three procedures resolve a widget AS the viewer. They live in `embedContract` (`@checkstack/embed-common`) and are served under `/api/embed/v1/`.

| Procedure | Input | Output |
| --- | --- | --- |
| `listWidgets` | `{ surface, entityRef?, environment }` | `WidgetDescriptor[]` |
| `resolveWidgetData` | `{ widgetId, entityRef, environment }` | `WidgetDataEnvelope` |
| `resolveEntityLinks` | `{ entityRefs, environment }` | `EntityLink[]` |

`surface` is `entity-section`, `entity-card` or `home`. `environment` defaults to `production` and falls back to the worst environment when unknown. Every widget DTO carries `freshAt` (an ISO 8601 timestamp) and `openUrl` (a deep link back to Checkstack), so a host can always show "updated N ago" and "Open in Checkstack".

A `home` widget is not entity-scoped. The Backstage host resolves it against the viewer's own Backstage user entity ref (`user:<namespace>/<name>`), but the Checkstack provider ignores that ref for the home surface and resolves "my systems" from the viewer's Checkstack identity: the systems their teams own or edit (a manage-level grant), plus the systems they follow (directly or through a followed group), intersected with what they can read. A viewer with no such system sees the widget's denied/empty state, never another user's data.

Authorization follows `.claude/rules/rlac.md`. `listWidgets` is gated by the `embed.widget.read` rule with the `type` mode; `resolveEntityLinks` uses the `listFilter` mode, so suggestions are scoped to what the caller can read before the result is capped. `resolveWidgetData` is handler-enforced: a Backstage entity ref is not a Checkstack system id, so no declarative mode can name the resolved system. The handler resolves the ref to systems and filters them through the pure `decideWidgetDataAccess` function, which is pinned per principal kind by a behavioral test.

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

## The widget layout schema

A widget is data, not code. Its layout is a JSON tree of layout primitives (`stack`, `row`, `columns`, `grid`, `section`, `divider`) and elements (`stat`, `bigNumber`, `badge`, `statusDot`, `icon`, `text`, `keyValue`, `list`, `table`, `progress`, `sparkline`, `timeSeries`, `bar`, `heatStrip`, `link`). There is no raw CSS, HTML or JS, and no colour literal: every visual choice is a semantic token (`tone`, `accent`, `emphasis`, `size`, `density`), which the host maps to its own theme.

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

The write-level scope is the platform's read-only `none` scope, reused so the scope grammar stays `checkstack:*`. Viewer reads never get a write scope.

## Import provider config

A `backstage` import provider reads a Backstage catalog as a read-only service account and creates Checkstack systems for entities annotated `checkstack.dev/import: "true"`, limited by a namespace and kind allow-list. The allow-list and the team defaults persist as the provider's JSON config. Every secret field is listed in `BACKSTAGE_IMPORT_SECRET_FIELDS` (currently `authToken`) so the platform encrypts it, rather than special-casing one field name.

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
| `entity-card` | Health (the linked system's status and checks summary) | healthcheck |
| `home` | Open problems | problems |
| `home` | My systems | catalog |
| `home` | Upcoming maintenance | maintenance |
| `home` | SLO budget | slo |
| `home` | Recent runs | healthcheck |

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

The embed platform owns `embed.resolveEntityLinks` and stays ignorant of Backstage. A host contributes an `EntityLinkProvider` through `entityLinkProviderExtensionPoint` (`@checkstack/embed-backend`); `@checkstack/backstage-backend` is the Backstage provider. It reads the caller's readable systems AS the caller (a user-scoped RPC client, so the platform never imports `@checkstack/catalog-common`), then turns the stored links plus name suggestions into links scoped per viewer.

The provider also answers the `boundSystemIds` versus `readableSystemIds` split `resolveWidgetData` needs: a ref that links to a system the caller cannot read is still "bound" (so the platform can tell "not linked" from "no readable system"), but only the readable systems appear in the widget data.
