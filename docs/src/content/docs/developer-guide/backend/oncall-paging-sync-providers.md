---
title: Writing a paging-sync provider
description: Mirror on-call pages to an external incident system with durable delivery, retries and inbound acknowledgements, with a fixture plugin as the example.
---

A paging-sync provider mirrors the life of an on-call page (opened, escalated, acknowledged, resolved, expired) to an external incident system and takes acknowledgements and resolutions back. It is a different extension point from a [schedule provider](/checkstack/developer-guide/backend/oncall-schedule-providers/): a schedule provider tells on-call WHO is on call, a paging-sync provider tells an outside system WHAT happened to a page. Read [On-call](/checkstack/developer-guide/backend/oncall/) first for the page lifecycle.

## The shape of a provider plugin

The PagerDuty names on this page are an example; no such plugin ships.

A provider plugin depends only on `@checkstack/backend-api`, `@checkstack/common`, `@checkstack/oncall-backend-api` and, for its connection, `@checkstack/integration-backend-api`. It never imports `oncall-backend`. It registers two things, like a schedule provider:

| Registration | Purpose |
| --- | --- |
| `integrationProviderExtensionPoint` | A connection kind (URL, API key as a secret, a connection test). Admins manage it under **Settings > Integrations**. |
| `pagingSyncProviderExtensionPoint` | The `PagingSyncProvider` itself. |

```ts
export default createBackendPlugin({
  metadata: pluginMetadata, // pluginId: "oncall-pagerduty"
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        env.getExtensionPoint(integrationProviderExtensionPoint).register(pagerDutyConnection);
        env.getExtensionPoint(pagingSyncProviderExtensionPoint).register(pagerDutySync);
      },
    });
  },
});
```

The handle is bound to your plugin. The provider's local `id` is `pagerduty`; the stored and served id is `oncall-pagerduty.pagerduty`, which is also the id of the integration connection kind a target points at. A duplicate id throws and names both plugins, and the provider leaves with the plugin on uninstall.

## The contract

```ts
// @checkstack/oncall-backend-api
export interface PagingSyncProvider<TConfig = unknown>
  extends RegistryDefinition<TConfig, PagingSyncCapabilities> {
  capabilities: { inbound: boolean; services: boolean };
  testConnection(args: { config: TConfig }): Promise<ConnectionTestOutcome>;
  syncPage(args: {
    config: TConfig;
    page: PageSyncPage;
    event: PageSyncEvent;
    link: ExternalPageLink | null; // where the page already lives, null before the first sync
    externalServiceId: string | null; // the service the target points at
    idempotencyKey: string; // stable per (page, target, event)
  }): Promise<ExternalPageLink | null>;
  /** capabilities.services */
  listServices?(args: { config: TConfig; cursor: string | null }): Promise<{
    services: readonly PagingSyncService[];
    nextCursor: string | null;
  }>;
  /** capabilities.inbound */
  bindInbound?(args: { inbound: PagingSyncInbound }): void;
}
```

It is a `RegistryDefinition`: `label` and `description` are `Text`, `config` is a `Versioned` connection config (the same one your integration provider uses), and `capabilities` are declared flags. Registration rejects a provider whose flags and methods disagree (`inbound` needs `bindInbound`, `services` needs `listServices`).

`syncPage` receives ONE method call per lifecycle event. `event.type` is `opened`, `escalated`, `acknowledged`, `resolved` or `expired`. **Ignore event types you do not know**: new ones are added without a breaking change. The `page` is read when the event is delivered, so it is current even after a retry; `page.status`, `page.source` and `page.severity` are open strings, treat unknown values as "other".

```ts
syncPage: async ({ config, page, event, link, externalServiceId, idempotencyKey }) => {
  switch (event.type) {
    case "opened": {
      const incident = await pagerDuty(config).createIncident({
        title: page.title,
        service: externalServiceId,
        dedupKey: idempotencyKey, // a redelivery must not open a second incident
        urgency: page.severity === "critical" ? "high" : "low",
        details: page.url,
      });
      return { externalId: incident.id, url: incident.htmlUrl };
    }
    case "acknowledged":
    case "resolved": {
      if (!link) return null; // the incident was never created
      await pagerDuty(config).update({ id: link.externalId, status: event.type });
      return link;
    }
    default: {
      return link; // escalated, expired and anything new
    }
  }
},
```

Return the link on the FIRST call so later events find it (on-call stores it in `page_external_links`). Return `null` when nothing is tracked. **Throw to have the delivery retried.**

## Delivery guarantees

- **Durable.** Every event is a row of the outbox table in Postgres and a queue job. A pod that dies mid-delivery loses its lease after two minutes and another pod delivers the row; a lost queue job is re-enqueued by a sweep.
- **In order.** The events of one page and target are delivered oldest first. A later event never overtakes an earlier one that is still retrying.
- **At least once.** A crash between your API call and on-call recording it delivers the event again. Make `syncPage` idempotent with `idempotencyKey` (use it as the external system's dedup key) and `link`.
- **Retried and surfaced.** A throw is recorded on the row (`attempts`, `last_error`), on the page timeline as `sync_failed`, and retried by the queue and the sweep, up to 8 attempts per event. After that the event is marked `failed`, the timeline says so, and later events are still delivered. A failing provider never fails the page itself. Put the cause in the error message ("PagerDuty answered 401: the API key was rejected"), never a secret or a request body; the message is stored and shown.
- **Uninstall.** When the plugin is removed its deliveries fail visibly ("not installed") instead of disappearing.

## Taking acknowledgements back

When `capabilities.inbound` is true the host calls `bindInbound` once, with callbacks BOUND to your provider (they can only reach pages synced through it, and cannot be called with another provider's id):

```ts
interface PagingSyncInbound {
  acknowledge(args: { externalId: string; actor?: { externalId?; email?; name? } | null; at?: Date }): Promise<{ status }>;
  resolve(args: { externalId: string; actor?: PagingSyncActorRef | null; at?: Date }): Promise<{ status }>;
  openLinks(args: { limit: number }): Promise<Array<{ externalId: string; connectionId: string | null }>>;
}
```

Call them from your webhook route or from a polling job (`openLinks` lists the links of pages that are still open or acknowledged, with the connection to poll through). Each answers a `status`: `applied`, `already-applied`, `page-closed`, `unknown-link` or `unattributed`. They are idempotent and never throw for a repeat, because external systems deliver at least once.

- The acknowledgement is credited to the person the `actor` maps to (a manual mapping, else a verified email, in the target's connection scope). When nobody maps, it is credited to the first person paged at the page's current level, so an incident acknowledged in PagerDuty by someone Checkstack does not know still stops the escalation. `unattributed` means there was nobody to credit at all; the timeline gets a note.
- A change that came from your provider is not sent back to it (no echo), but other targets are told.
- A callback made before on-call has started rejects with "not ready yet"; answer your webhook with a 5xx so the external system retries.

## Targets

An administrator sends on-call alerts to your provider with a target (**Incidents > Sync with other tools**, or the `createPagingSyncTarget` procedure): the provider, one of its connections and optionally a service (`listServices` fills the picker). Every page is mirrored to every enabled target. The page detail shows, per target, the external id, a link and whether delivery is in sync, waiting for a retry or failed.

## Testing a provider

The on-call package tests the whole pipeline with a fixture provider (`core/oncall-backend/src/fixtures/paging-sync-fixture.ts`): a tiny in-memory incident system with every call recorded and failures scripted (`script.failNext`). `paging-sync-flow.test.ts` registers it as a plugin would and proves:

1. a page opening reaches the provider with the right page, event, service and idempotency key;
2. an acknowledgement in Checkstack reaches it with the person and the link;
3. an external acknowledgement acknowledges the page once, is idempotent and is not echoed back;
4. a throwing provider is retried, recorded and cannot be overtaken by later events;
5. uninstalling the plugin removes the provider, and a duplicate id throws naming both plugins.

Do the same for yours against a fake of the tool's HTTP API (`Bun.serve`), and keep a real-protocol test in the integration lane when the tool can run in a container.
