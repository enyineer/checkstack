---
title: Writing an on-call schedule provider
description: "Contribute an external schedule source to on-call, with the GoAlert provider as the example: contract, connection, user mapping and tests."
---

A schedule provider lets on-call read a rotation that lives in another tool. This page walks through the GoAlert provider (`plugins/oncall-goalert-backend`) because it is small, uses a real API and is tested against the real service. Read [On-call](/checkstack/developer-guide/backend/oncall/) first for the data model and the extension point. To mirror pages to an incident system instead, see [Writing a paging-sync provider](/checkstack/developer-guide/backend/oncall-paging-sync-providers/).

## The shape of a provider plugin

A provider plugin depends only on platform and contract packages: `@checkstack/backend-api`, `@checkstack/common`, `@checkstack/oncall-backend-api` and, for its connection, `@checkstack/integration-backend-api`. It never imports `oncall-backend`. It registers two things:

| Registration | Purpose |
| --- | --- |
| `integrationProviderExtensionPoint` | A connection kind: URL, credentials (secrets), a connection test. Admins manage it under **Settings > Integrations**. |
| `scheduleProviderExtensionPoint` | The `ScheduleProvider`: a label, a versioned config, declared capabilities, `testConnection`, list schedules, list shifts and an optional alert hand-off. |

```ts
export default createBackendPlugin({
  metadata: pluginMetadata, // pluginId: "oncall-goalert"
  register(env) {
    env.registerInit({
      deps: { logger: coreServices.logger },
      init: async ({ logger }) => {
        env
          .getExtensionPoint(integrationProviderExtensionPoint)
          .register(createGoAlertIntegrationProvider());
        env
          .getExtensionPoint(scheduleProviderExtensionPoint)
          .register(createGoAlertScheduleProvider());
      },
    });
  },
});
```

The integration provider's local id and the schedule provider's `id` are the same (`goalert`). Both are qualified by the plugin id: `oncall-goalert.goalert` is the id stored on a schedule that mirrors GoAlert AND the id of the integration connection kind, which is how on-call checks that a schedule points at a connection of the right kind. The handle is bound to your plugin, so there is no `pluginMetadata` argument.

## Config and secrets are on-call's job

A schedule stores only a connection id (`providerConfigRef`). `oncall-backend` wraps every external provider so that the `config` your methods receive is the **resolved connection config**: the connection is read through the integration platform's connection store, secrets (`secret({ id })` fields, `${{ secrets.NAME }}` references) are resolved by the secrets platform, the result is parsed with the provider's versioned `config` and handed to you. A missing connection, or a connection of another provider, becomes a clear error before your code runs. You never read a secret store and you never log the config.

```ts
export const GoAlertConnectionSchema = defineForm(
  z.object({
    baseUrl: field.ui(configString({ "x-destination": true }).url().max(2048), { label: "GoAlert URL", section: "connection" }),
    authMode: field.enum(["apiKey", "password"], {
      label: "Sign in with",
      section: "auth",
      labels: { apiKey: "API key", password: "Username and password" },
    }),
    apiKey: field.ui(secret({ id: "apiKey" }).optional(), { label: "API key", section: "auth" }),
    // ...
  }),
  { sections: [/* ... */] },
).schema;
```

The same versioned config is the connection form, the integration provider's `config` and the schedule provider's `config`, so the two cannot drift:

```ts
export const GOALERT_CONNECTION_CONFIG = new Versioned({ version: 1, schema: GoAlertConnectionSchema });

export function createGoAlertScheduleProvider(): ScheduleProvider<GoAlertConnectionConfig> {
  return {
    id: "goalert",
    label: "GoAlert",
    description: "Mirror on-call schedules from GoAlert and hand pages off to a GoAlert service.",
    icon: "PhoneCall",
    capabilities: { shifts: true, alerts: true },
    config: GOALERT_CONNECTION_CONFIG,
    // ...methods below
  };
}
```

`label` and `description` are `Text` (a plain string or a message reference), and the editor offers the provider by that label. When a stored connection no longer fits `config` (a field was added), the editor shows a message naming the field paths and asks the admin to save the connection again; values are never echoed. Bump the version and add a migration to `config` whenever the shape of the connection changes.

## Methods

```ts
testConnection: async ({ config }) => ({ ok: true, message: `Connected. ${n} schedules visible.` }),
listSchedules: async ({ config }) => ({ schedules: await client(config).listSchedules(), nextCursor: null }),
listShifts: async ({ config, externalScheduleId, from, to }) => ({
  shifts: await client(config).listShifts({ scheduleId: externalScheduleId, from, to, now: now() }),
  nextCursor: null,
}),
createAlert: async ({ config, externalServiceId, summary, dedupKey, details, severity, priority, escalationTarget, links }) => {
  await postGenericAlert({ config, integrationKey: externalServiceId, body: alertBody({ summary, details, dedupKey }) });
  return { externalAlertId: dedupKey };
},
resolveAlert: ({ config, externalServiceId, externalAlertId }) =>
  postGenericAlert({ config, integrationKey: externalServiceId, body: { dedup: externalAlertId, action: "close" } }),
```

- **Declare what you implement.** `capabilities.shifts` requires `listSchedules` and `listShifts`, `capabilities.alerts` requires `createAlert` and `resolveAlert`. Registration fails with the plugin named when a flag and its methods disagree.
- **Lists are pages.** Return `{ schedules, nextCursor }` / `{ shifts, nextCursor }`. Return `nextCursor: null` when the answer is complete; otherwise the host calls again with the cursor you returned (at most 100 pages).
- **`testConnection` never throws for a bad check.** Answer `ok: false` with a sentence for people ("The API key was created for a different query"); a throw is also turned into a failed result. Never put a secret in `message` or `details`.
- **`listShifts` returns `[from, to)` exactly.** Clip what the API returns to the window and merge adjacent shifts of the same person. GoAlert answers from its own "now" and rounds to the minute, so the provider asks from slightly in the past (to keep the shift in progress) and clips locally. A window entirely in the past asks nothing and returns no shifts.
- **People are `ExternalUserRef`s.** Return the provider's own id, the name and the email. Leave `checkstackUserId` null: matching to Checkstack users is on-call's job (below).
- **Hand-off is optional.** Implement `createAlert` and `resolveAlert` only if the tool can page on its own. `externalServiceId` says where the alert goes; both methods get it, because GoAlert's generic API is keyed by the service and answers without an alert id, so the dedup key (the Checkstack page id) is the external alert id. A call that failed is repeated, so raising the same `dedupKey` again must not create a second alert, and closing a closed alert must succeed. When raising got no answer, `resolveAlert` gets the `dedupKey` as `externalAlertId`. The alert also carries the page's `severity`, a `priority` and `escalationTarget` the attachment names (both `null` when it names none) and `links` back to the page; map the ones your tool has fields for and put the rest in the details text, as GoAlert's generic API (which has none of them) does.
- **Errors are for people.** Throw messages that name the cause and the fix ("The API key was created for a different query"), never the secret. On-call shows them in the editor and in the connection test.

## How people become Checkstack users

On-call maps the `ExternalUserRef`s you return to Checkstack users after the shifts are read, so a mapping change applies on the next read and nothing about it is cached with the shifts:

1. A **manual mapping** (table `external_user_mappings`, keyed by provider, connection and the provider's person id).
2. A **verified email** match. Only a verified, non-placeholder email matches, and an address two users share matches nobody. The index is built from the auth plugin's identity facts and kept on the shared platform cache for a minute.

The pure rule is exported from `@checkstack/oncall-backend-api` so a provider's own tests can assert it against its real data:

```ts
const matched = matchExternalUsers({
  refs,
  verifiedEmails: buildVerifiedEmailIndex({ users }),
  manual: new Map(),
});
```

Mapping edits are the `setExternalUserMapping` procedure. A mapping is shared by every schedule on the same connection, so the procedure needs the global manage rule rather than a team grant.

## The editor

The schedule editor asks `listScheduleProviders` (label, kind and capabilities come from your definition), then `listProviderConnections` and `listProviderSchedules` (a live call to your `listSchedules`, all pages) so a new provider appears in the **Source** section with no frontend code. A provider failure is shown as is, never as an empty list.

## Testing a provider

Two lanes, both required:

1. **Unit tests** against an in-process fake of the tool's HTTP API (`Bun.serve`): request shape, paging, window clipping, every error message.
2. **A real-protocol test** in the integration lane. GoAlert runs from the official image in `docker-compose-it.yml` (pinned by tag and digest, with its own Postgres) and is bootstrapped non-interactively: `goalert migrate`, then `goalert add-user --admin`. The suite creates its fixture through GoAlert's own API (users with emails, a daily rotation, a schedule, a service with a Generic API key, API keys) and asserts `listShifts` against the tool's own answer for the rotation, the email mapping of both users, `createAlert` visible in GoAlert and closed by `resolveAlert`, and each bad-credential message.

```bash
docker compose -f docker-compose-it.yml up -d --wait goalert
CHECKSTACK_IT=1 CHECKSTACK_IT_PROTOCOLS=1 bun test plugins/oncall-goalert-backend/src/goalert.it.test.ts
```

> [!TIP]
> Compute the expected shifts from the tool, not from your own idea of its rotation maths. The GoAlert test reads `activeUserIndex` and `nextHandoffTimes` from GoAlert's rotation and compares them with what `listShifts` returned.
