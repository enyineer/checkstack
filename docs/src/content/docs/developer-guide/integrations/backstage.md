---
title: "Backstage"
description: "Install the Checkstack plugins for Backstage: widgets on entity pages and the home page, catalog import, team sync, identity mapping and link review."
sidebar:
  order: 1
---

The Checkstack plugins for Backstage show Checkstack health, problems, incidents, maintenance and SLOs inside your developer portal, as the signed-in person: their Checkstack account decides what they see, and someone without access sees nothing rather than an empty widget. On the Checkstack side the same integration imports Backstage catalog entities as systems, syncs owner groups to teams and links Backstage users to Checkstack accounts.

The plugins are open source at [github.com/enyineer/checkstack-backstage](https://github.com/enyineer/checkstack-backstage) and published to npm. This page is the setup guide; the contracts they build against are on [Backstage interface](/checkstack/developer-guide/integrations/backstage-interface/) and the Checkstack-side import, team sync and identity features are on [Backstage import, teams and identity](/checkstack/developer-guide/integrations/backstage-import/).

## What you get

| Surface | What it shows |
| --- | --- |
| Checkstack tab on an entity page | The linked system's health, health checks, open problems, incidents, maintenance and SLO budget, with an environment picker and an "Open in Checkstack" link. |
| Status card on the entity overview | One toned badge for the linked system's health and its checks summary. |
| Home page widgets | Problems in my systems, My systems, Upcoming maintenance, SLO budget, Recent health check runs and Your dashboards. |
| Setup checker (`/checkstack/setup`) | Whether Checkstack is reachable, the widget schema matches, the client is registered and tokens are encrypted. |
| Personal connection (`/checkstack`) | Connect or disconnect your own Checkstack account. |
| Link review (`/checkstack/links`) | The component-to-system links Checkstack knows, with Link, Reject and Restore for people who manage the system. |

## Requirements

| You need | Version |
| --- | --- |
| Checkstack | 1.0.0-rc.11 or later, reachable from the Backstage backend |
| Backstage | 1.57 or later, with the New Frontend System and the new backend system |
| Node.js | 24 or later (the Backstage requirement) |

The plugins read Checkstack over its API, so they do not need to be installed in Checkstack. A scheduled workflow in the plugin repository runs the plugin's contract suite against the newest Checkstack release candidate every day, so a Checkstack change that breaks the plugins is caught before you upgrade.

## Install the plugins

There are four packages. The frontend and the backend plugin are required; the catalog module and the shared types come along.

| Package | Role |
| --- | --- |
| [`@checkstack/backstage-plugin`](https://www.npmjs.com/package/@checkstack/backstage-plugin) | Frontend: the entity tab, status card, home widgets, setup checker, Connect flow and link review. |
| [`@checkstack/backstage-plugin-backend`](https://www.npmjs.com/package/@checkstack/backstage-plugin-backend) | Backend: OAuth client registration, the per-user token store and the as-the-viewer proxy. |
| [`@checkstack/backstage-plugin-catalog-backend-module`](https://www.npmjs.com/package/@checkstack/backstage-plugin-catalog-backend-module) | Catalog module that reads the Checkstack annotations without making external calls. |
| [`@checkstack/backstage-plugin-common`](https://www.npmjs.com/package/@checkstack/backstage-plugin-common) | Shared schemas and constants. |

```bash
yarn --cwd packages/app add @checkstack/backstage-plugin
yarn --cwd packages/backend add @checkstack/backstage-plugin-backend @checkstack/backstage-plugin-catalog-backend-module
```

Register the backend packages in `packages/backend/src/index.ts`:

```ts
backend.add(import('@checkstack/backstage-plugin-backend'));
backend.add(import('@checkstack/backstage-plugin-catalog-backend-module'));
```

The frontend plugin is picked up by feature discovery when `app.packages` is `all` in `app-config.yaml`. Without discovery, add it to `createApp`:

```tsx
import checkstackPlugin from '@checkstack/backstage-plugin';

export default createApp({ features: [catalogPlugin, checkstackPlugin] });
```

## Prepare Checkstack

The Backstage backend signs people in with Checkstack's OAuth server (authorization code with PKCE and a per-person consent), so turn on the MCP OAuth server and dynamic client registration once:

1. Open **Settings > Organization > Sign-in** and select the **MCP server** tab.
2. Turn on the MCP server and **Allow dynamic client registration**.

The Backstage backend registers itself once as a confidential client named "Backstage" on its first start, stores the client encrypted in Backstage's database and reuses it on every restart. If you would rather not allow dynamic registration, register a client by hand and give Backstage its `clientId` and `clientSecret` (see the config below).

The connection asks for these scopes:

| Scope | Why |
| --- | --- |
| `openid`, `offline_access` | Identify the person and keep the connection alive. |
| `checkstack:read` | Read widgets as the person. |
| `checkstack:write:none` | An explicit read-only write level. The plugin never asks for a write level. |
| `catalog.system.manage` | Only when you set `checkstack.allowLinkManagement` (see [Link review](#link-review)). |

> [!NOTE]
> Dynamic registration accepts an `http` redirect URI only on a loopback host. In production run Backstage on `https`, which works everywhere. For local development keep `backend.baseUrl` at `http://localhost:7007`.

## Configure Backstage

Only `checkstack.baseUrl` is required in `app-config.yaml`, plus an encryption secret for the stored tokens:

```yaml
checkstack:
  baseUrl: https://checkstack.example.com
  # Encrypts each person's Checkstack tokens at rest (AES-256-GCM). Required
  # unless backend.auth.keys[0].secret is set, in which case a plugin-scoped
  # key is derived from that secret instead.
  tokenEncryptionSecret: ${CHECKSTACK_TOKEN_SECRET}
  # Optional: a pre-registered client, used instead of dynamic registration.
  # clientId: checkstack-backstage
  # clientSecret: ${CHECKSTACK_CLIENT_SECRET}
  # Optional: let people who manage a system Link, Reject and Restore links.
  # allowLinkManagement: true
```

Open `/checkstack/setup` in Backstage to check the wiring. It reports whether Checkstack answers, whether the widget schema it serves matches the one the plugin pins, which registration method is active and where the token secret comes from.

## Annotate entities

A catalog entity links to Checkstack with one of two annotations:

```yaml
apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: checkout-api
  annotations:
    # Link to a system that already exists in Checkstack.
    checkstack.dev/system-id: 6f1c1d7e-0000-4000-8000-000000000000
spec:
  type: service
  lifecycle: production
  owner: team-payments
---
apiVersion: backstage.io/v1alpha1
kind: Component
metadata:
  name: ledger-service
  annotations:
    # Have Checkstack create and own a system for this component.
    checkstack.dev/import: "true"
spec:
  type: service
  lifecycle: production
  owner: team-payments
```

An entity with `checkstack.dev/system-id` is linked by annotation. An entity with `checkstack.dev/import: "true"` is imported (next section) and linked as an imported system. Checkstack also suggests links by repository URL and name; a suggestion is never applied until someone accepts it in the link review.

## Import the catalog, sync teams and map identities

Checkstack reads your catalog through a GitOps provider of type `backstage`. Give Checkstack a read-only token in Backstage:

```yaml
backend:
  auth:
    externalAccess:
      - type: static
        options:
          token: ${CHECKSTACK_CATALOG_TOKEN}
          subject: checkstack
        accessRestrictions:
          - plugin: catalog
```

Then create the provider under **Settings > GitOps** with the Backstage backend URL, the token, and the namespaces and kinds that may create systems. Checkstack must reach the Backstage backend over the network; loopback, link-local and cloud-metadata addresses are refused, private addresses (`10.x`, `192.168.x`) work.

Once the provider exists, **Settings > Organization > Backstage setup** gives you the dry runs and the apply buttons for the three admin features. They are described on [Backstage import, teams and identity](/checkstack/developer-guide/integrations/backstage-import/):

- Import preview: what a sync would create, update and orphan.
- Team sync: one Checkstack team per Backstage owner group, with membership taken from the group's members (both `spec.members` and the members the catalog derives from each user's `spec.memberOf`). A member added by hand is never removed.
- Identity mapping: match Backstage users to Checkstack accounts by the same sign-in provider or by a directory key. An ambiguous key never links.

## Add the home widgets

Backstage's home page lists widgets in its **Add widget** dialog. To show the Checkstack widgets by default, give the home page a default layout in `app-config.yaml`:

```yaml
app:
  extensions:
    - page:home:
        config:
          defaultConfig:
            - { component: checkstack-problems, column: 0, row: 0, width: 6, height: 5 }
            - { component: checkstack-my-systems, column: 6, row: 0, width: 6, height: 5 }
            - { component: checkstack-maintenance, column: 0, row: 5, width: 6, height: 5 }
            - { component: checkstack-slo-budget, column: 6, row: 5, width: 6, height: 5 }
            - { component: checkstack-recent-runs, column: 0, row: 10, width: 6, height: 5 }
            - { component: checkstack-dashboards, column: 6, row: 10, width: 6, height: 5 }
```

A home widget is not tied to an entity. It shows the systems your Checkstack account owns, edits or follows, so a person who follows nothing sees the empty state, which is the correct answer for them.

## Link review

`/checkstack/links` lists the components that claim your systems, the suggestions and the rejected links. By default the connection is read-only, so the page is a review: Link, Reject and Restore are hidden because Checkstack would deny them.

To let people who manage a system act on links, set `checkstack.allowLinkManagement: true`. The connection then asks for exactly one extra rule, `catalog.system.manage`, and Checkstack still checks the person's own access on every action: someone who cannot manage a system gets a denied action, never a wider one. People connected before you turned it on reconnect once from `/checkstack` to pick up the new rule.

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| The backend fails to start with "Missing a token encryption secret" | Set `checkstack.tokenEncryptionSecret`, or `backend.auth.keys[0].secret`. |
| `/checkstack/setup` shows the client is not registered | Turn on **Allow dynamic client registration** in Checkstack and restart Backstage, or configure `clientId` and `clientSecret`. |
| Registration is refused for the redirect URI | An `http` redirect is only accepted on loopback. Serve Backstage on `https` or use `http://localhost`. |
| Registration is rejected after many restarts | The per-IP registration limit is exhausted. Raise **Registrations per IP** in Checkstack; the plugin registers once and reuses the client afterwards. |
| The Checkstack tab says the entity is not linked | Add `checkstack.dev/system-id` or `checkstack.dev/import: "true"`, then wait for the next catalog sync (about five minutes) or trigger a sync on the provider. |
| A widget says "No data you can see" | Your Checkstack account cannot read the linked system. Check its team grants, or follow the system for the home widgets. |
| Home widgets are missing | Add them with **Add widget**, or set the `defaultConfig` layout above. |
| The import cannot read the catalog | Checkstack refuses loopback addresses. Use a hostname or private IP that Checkstack reaches, and check the static token's `accessRestrictions`. |
| Link, Reject and Restore are hidden | The connection is read-only. Set `checkstack.allowLinkManagement: true` and reconnect. |
| Team sync adds no members | Members resolve through linked identities. Run the identity mapping first, then preview the team sync again. |

## Related

- [Backstage interface](/checkstack/developer-guide/integrations/backstage-interface/)
- [Backstage import, teams and identity](/checkstack/developer-guide/integrations/backstage-import/)
- [Send alerts to Backstage](/checkstack/user-guide/guides/send-alerts-to-backstage/)
- [Connect an MCP client](/checkstack/user-guide/guides/connect-an-mcp-client/)
