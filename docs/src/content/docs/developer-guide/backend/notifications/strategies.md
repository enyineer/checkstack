---
title: "Notification Strategies"
description: "Deliver Checkstack notifications through your own channel: contacts, settings, message formats and results."
---

The Notification Strategy system enables plugins to deliver notifications to users through external channels (email, Slack, Discord, Telegram and others), extending beyond the platform's in-app notification system.

## Architecture Overview

```mermaid
graph TD
    subgraph "Strategy Plugins"
        SMTP["notification-smtp-backend"]
        Slack["notification-slack-backend"]
        Telegram["notification-telegram-backend"]
    end

    subgraph "notification-backend-api (contract)"
        EP["Extension Point"]
    end

    subgraph "Notification Backend"
        Registry["Strategy Registry"]
        Router["RPC Router"]
    end

    subgraph "Other Plugins"
        HC["healthcheck-backend"]
        Auth["auth-backend"]
    end

    SMTP --> EP
    Slack --> EP
    Telegram --> EP
    EP --> Registry
    HC -->|"S2S RPC"| Router
    Auth -->|"S2S RPC"| Router
    Router --> Registry
```

## Core Concepts

### Namespaced Strategy IDs

Strategies are namespaced by their owning plugin's ID to prevent conflicts:

```typescript
// Plugin: notification-smtp-backend
// Strategy ID: smtp
// Qualified ID: notification-smtp.smtp
```

### Dynamic Access Rules

Each registered strategy automatically generates an access rule:

```text
Format: {ownerPluginId}.strategy.{strategyId}.manage
Example: notification-smtp.strategy.smtp.manage
```

These access rules can be assigned to roles to control which users can receive notifications via specific channels.

A channel can describe its rule or opt out of gating:

```typescript
access: {
  description: "Receive alerts by email",   // Text; default: "Use <label> notification channel"
  unrestricted: true,                       // no rule: every signed-in person may use the channel
},
```

### Where the contract lives

Everything a channel plugin needs is in **`@checkstack/notification-backend-api`**: `NotificationStrategy`, `defineNotificationStrategy`, the extension points (`notificationStrategyExtensionPoint`, audience, follow, resource-access, acknowledge), the delivery hooks, the message formats and the rendering helpers (`toRichNotification`, `postJson`, `createWebhookFetch`, the markdown converters). A channel depends on that package and on `@checkstack/backend-api`, never on `@checkstack/notification-backend` (the platform plugin itself, which exports only its default plugin).

### Contact Resolution

Strategies declare how they obtain user contact information:

| Type | Description | Example |
|------|-------------|---------|
| `auth-email` | Uses `user.email` from auth system | SMTP |
| `user-config` | User provides via settings form (`field`, optional `fallbackToEmail`) | Telegram (chat ID) |
| `oauth-link` | Requires OAuth flow; the type requires an `oauth` config | Microsoft Teams |
| `identity` | A proven personal address in another system; the type requires `personal` (see [Personal channels](#personal-channels-the-personal-hook)) | Backstage |
| `custom` | The channel supplies `resolve({ user, preference })` and returns the contact (or `undefined` to skip the person) | Custom integrations |

The first four are mechanisms the platform runs the setup UI for. `custom` is the open one: a channel with an unusual way of finding people supplies the resolution itself and never needs a platform change.

```typescript
contactResolution: {
  type: "custom",
  resolve: async ({ user, preference }) => lookupHandle({ email: user.email, saved: preference?.userConfig }),
},
```

The requirement is part of the type: a strategy with `oauth-link` must provide `oauth`, one with `identity` must provide `personal`, and no other resolution accepts either. A returned placeholder (`"undefined"`, an empty string) is never a contact.

### Personal channels: the `personal` hook

Some channels reach a person at their own address in another system: a Backstage user entity, a directory account. Such an address must be **proven** before anything is sent to it, because a guessed address delivers one person's alerts to someone else. Declare `contactResolution: { type: "identity" }` and a `personal` block; the platform then owns the whole lifecycle (storage, codes, sign-in, suggestions, the upgrade of old settings, the user and admin UI) and the strategy only describes its system.

```ts
const strategy: NotificationStrategy<Config, undefined, undefined, undefined, Address> = {
  id: "backstage",
  contactResolution: { type: "identity" },
  personal: {
    address: z.object({ entityRef: z.string().regex(/^user:[a-z0-9-]+\/[\w.-]+$/) }),
    describe: ({ address }) => address.entityRef,     // shown to people
    contact: ({ address }) => address.entityRef,      // passed to send() as `contact`
    parseInput: ({ input }) => parseEntityRefInput({ input }), // manual entry, or undefined
    inputHint: "user:default/jane.doe",
    // Optional: "Sign in with <channel>" (OIDC authorization code + PKCE).
    login: ({ config }) => ({
      discoveryUrl: `${config.baseUrl}/api/auth/.well-known/openid-configuration`,
      client: config.oauthClientId
        ? { type: "static", clientId: config.oauthClientId, clientSecret: config.oauthClientSecret }
        : { type: "metadata-document" },
      audiences: ["backstage"],
      nonce: "if-present",
      toAddress: ({ claims }) => addressFromSubject({ sub: claims.sub }),
    }),
    // Optional: suggestions from a directory, matched to a verified email or an admin-mapped field.
    directory: {
      fields: { "spec.profile.email": "Email", "metadata.name": "Entity name" },
      emailField: "spec.profile.email",
      customField: { prefix: "metadata.annotations.", label: "Annotation" },
      list: ({ config, cursor, fields }) => listCatalogUsers({ config, cursor, fields }),
      lookup: ({ config, address, fields }) => lookupCatalogUser({ config, address, fields }),
    },
    // Optional: what the release before identities stored.
    legacy: {
      fromUserConfig: ({ userConfig }) => {
        const parsed = legacyUserConfigSchema.safeParse(userConfig);
        return parsed.success && parsed.data.entityRef
          ? parseEntityRefInput({ input: parsed.data.entityRef })
          : undefined;
      },
      guess: ({ email }) => parseEntityRefInput({ input: `user:default/${email.split("@")[0]}` }),
    },
  },
  // ... label, config, messageFormat
  async send({ contact, notification, strategyConfig }) {
    // `contact` is the proven address
    return deliver({ contact, notification, strategyConfig });
  },
};
```

`parseEntityRefInput`, `addressFromSubject`, `listCatalogUsers` and `lookupCatalogUser` are the Backstage plugin's own helpers in [`plugins/notification-backstage-backend/src/catalog.ts`](https://github.com/enyineer/checkstack/blob/main/plugins/notification-backstage-backend/src/catalog.ts); `legacyUserConfigSchema` is the zod schema of the settings the previous release stored. Your strategy supplies the equivalents for its own system.

What the platform does with it:

- **Proof.** An address becomes active only through sign-in (`login`), a 6-digit code sent to the address through the channel itself (`coreServices.verification`, see [Verification codes](/checkstack/developer-guide/backend/verification-codes/)), or an admin mapping on a sign-in account id that the admin vouched for. An address is held by one Checkstack user at a time.
- **Sign-in client.** `client` is either `{ type: "static", clientId, clientSecret? }` (registered in the other system) or `{ type: "metadata-document" }`: Checkstack serves an OAuth Client ID Metadata Document at `/api/notification/identity/client-metadata/<strategyId>` and uses that URL as the client id. The callback is `/api/notification/identity/callback`. The ID token is checked for `iss`, `aud` (the client id or one of `audiences`), `exp` and, the nonce (`nonce: "required"`, the default; Backstage needs `"if-present"` because its ID tokens carry none); the JWKS is cached in the shared cache. No token is stored.
- **An incomplete list.** A list that is empty, or that misses more than half of the connected people (three or more), counts as a failed sync: nothing changes and the admin page shows why. Before an address is paused because the list does not contain it, `directory.lookup` is asked for that one person. Return `undefined` from `lookup` only when the person does not exist, and throw when you cannot tell.
- **Suggestions.** A daily job (and **Sync now**) reads `directory.list` page by page and matches entries to people by verified email, or by the admin's field mapping against a sign-in account id. A match becomes a suggestion the person answers (Turn on, Not me, Later). Placeholder emails (for example `name@ldap.local`) never match. An unreachable directory changes nothing and the job retries.
- **Pausing.** An active address the directory no longer lists, or now lists for someone else, is paused with a reason the person sees, until they act. An address that is back within a week resumes on its own, unless somebody else connected it meanwhile. Two people never share an active address.
- **Upgrade.** `legacy.fromUserConfig` turns saved settings into active identities once. `legacy.guess` (the old email-derived address) is never sent to directly: it becomes active only when the directory confirms it for that person's verified email, otherwise it is offered as a suggestion.
- **Delivery.** Fan-out loads every recipient's active address per channel in one query; a person without one is skipped, never guessed.

`personal.address` is the one schema for the stored address: the platform parses stored JSON and directory output against it, so a strategy never sees an address of the wrong shape.

## Implementing a Strategy

### 1. Create Plugin Structure

```text
plugins/notification-smtp-backend/
├── package.json
├── tsconfig.json
└── src/
    ├── plugin-metadata.ts
    └── index.ts
```

### 2. Define Configuration Schemas

Strategies can have up to three configuration layers:

```typescript
import { z } from "zod";

// Infrastructure config (SMTP server, API keys)
const smtpConfigSchemaV1 = z.object({
  host: configString({}).describe("SMTP server hostname"),
  port: configNumber({}).default(587).describe("SMTP server port"),
  secure: configBoolean({}).default(false).describe("Use TLS/SSL"),
  username: secret().max(4096).optional().describe("SMTP username"),
  password: secret().max(4096).optional().describe("SMTP password"),
  fromAddress: configString({}).email().describe("Sender email address"),
  fromName: configString({}).optional().describe("Sender display name"),
});

// Layout config (admin-customizable branding)
const smtpLayoutConfigSchemaV1 = z.object({
  logoUrl: configString({}).url().optional().describe("Logo URL (max 200px wide)"),
  primaryColor: configString({ "x-color": true }).default("#1f2937").describe("Button color"),
  accentColor: configString({ "x-color": true }).optional().describe("Accent color for buttons"),
  footerText: configString({}).default("This is an automated notification.").describe("Footer text"),
});
```

> **💡 Tip:** Use `configString({ "x-color": true })` for hex color fields and `secret()` for sensitive data. These render as specialized inputs in the admin UI (color picker, password field).

### 3. Implement the Strategy Interface

```typescript
import {
  htmlMessageFormat,
  formatMessageBody,
  plainTextMessageFormat,
  type NotificationStrategy,
} from "@checkstack/notification-backend-api";
import { wrapInEmailLayout } from "./email-layout"; // the SMTP plugin's own layout

const smtpStrategy: NotificationStrategy<SmtpConfig, undefined, SmtpLayoutConfig> = {
  id: "smtp",
  label: "Email (SMTP)",
  description: "Send notifications via email using SMTP",
  icon: "Mail",

  config: new Versioned({ version: 1, schema: smtpConfigSchemaV1 }),
  layoutConfig: new Versioned({ version: 1, schema: smtpLayoutConfigSchemaV1 }),

  // The text format this channel renders (see "Message formats").
  messageFormat: htmlMessageFormat,
  // What the channel can do, DECLARED (see "Capabilities").
  capabilities: { images: true },

  contactResolution: { type: "auth-email" },

  async send({ contact, notification, strategyConfig, layoutConfig }) {
    // Convert markdown body to HTML (see "Semantic Body" section below)
    const bodyHtml = notification.body
      ? formatMessageBody({ format: htmlMessageFormat, markdown: notification.body })
      : "";
    const plainText = notification.body
      ? formatMessageBody({ format: plainTextMessageFormat, markdown: notification.body })
      : notification.title;

    // Wrap in email layout with admin branding
    const html = wrapInEmailLayout({
      title: notification.title,
      bodyHtml,
      importance: notification.importance,
      action: notification.action,
      logoUrl: layoutConfig?.logoUrl,
      primaryColor: layoutConfig?.primaryColor,
      accentColor: layoutConfig?.accentColor,
      footerText: layoutConfig?.footerText,
    });

    await transporter.sendMail({
      from: strategyConfig.fromAddress,
      to: contact,
      subject: notification.title,
      text: plainText,
      html,
    });

    return { ok: true };
  },
};
```

### 4. Register via Extension Point

```typescript
import { createBackendPlugin } from "@checkstack/backend-api";
import { notificationStrategyExtensionPoint } from "@checkstack/notification-backend-api";
import { pluginMetadata } from "./plugin-metadata";

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        env.getExtensionPoint(notificationStrategyExtensionPoint).register(smtpStrategy);
      },
    });
  },
});
```

The extension point erases the strategy at the registry boundary with
`defineNotificationStrategy` (from `@checkstack/notification-backend-api`). The erased form
parses the stored strategy, user and layout configs through YOUR schemas before
it calls your typed `send`, `sendDigest`, `interactions` and `oauth` functions,
so they never receive a config that does not match its schema. A config that no
longer parses fails the delivery with `NotificationConfigInvalidError` (field
paths only, never values) instead of reaching your code malformed. Type your
strategy as `NotificationStrategy<TConfig, TUserConfig, TLayoutConfig>` (or let
`defineNotificationStrategy` infer the types from the schemas) and never cast a
config inside `send`.

### Capabilities

The platform decides what a channel can do from flags the channel **declares**, never from which optional members it happens to implement:

```typescript
capabilities: {
  digest: true,          // implements sendDigest()
  interactions: true,    // implements interactions (an Acknowledge button)
  connectionTest: true,  // implements testConnection()
  team: true,            // declares team destinations
  personal: true,        // declares a proven personal address
  oauth: true,           // declares an OAuth link
  threads: true,         // replies into notification.thread.root
  images: true,          // renders notification.imageUrl inline
  urgentPage: true,      // takes a more intrusive route for urgency: "page" (a phone call)
  requiresPublicBaseUrl: true,
  maxBodyLength: 4000,   // the channel's documented body limit
},
```

`defineNotificationStrategy` checks the flags that name a member against that member in both directions: `digest: true` without `sendDigest`, and a `sendDigest` without `digest: true`, are both rejected at registration. Every flag defaults to `false`. The registered strategy carries the resolved record (`strategy.capabilities`), which is what platform code reads.

### Message formats

The platform writes a message body as markdown. A channel declares the format it renders with `messageFormat`, an open contract (`NotificationMessageFormat`): an id, the inline syntax of the format (`link`, `strong`) and a `fromMarkdown` converter. The platform names no product, so a channel with its own format defines it next to its `send` instead of the platform growing a case for it.

```typescript
import type { NotificationMessageFormat } from "@checkstack/notification-backend-api";

// Slack's mrkdwn, defined by the Slack plugin (not by the platform).
export const slackMessageFormat: NotificationMessageFormat = {
  id: "slack-mrkdwn",
  syntax: {
    link: ({ name, url }) => `<${url}|${escapeSlackText({ text: name })}>`,
    strong: ({ text }) => `*${text}*`,
  },
  fromMarkdown: markdownToSlackMrkdwn,
};
```

The platform ships the generic formats: `markdownMessageFormat`, `plainTextMessageFormat` and `htmlMessageFormat`. `formatMessageBody({ format, markdown })` and `formatMessageSubjects({ format, subjects })` render through a format. Every built-in channel declares its format and is covered by a contract test (`scripts/notification-channel-contract.test.ts`), so a new channel must be added there.

### Lifecycle and results

- `testConnection({ config, logger, signal })` (with `capabilities.connectionTest`) is a no-send check of the admin config. It returns a `ConnectionTestOutcome` (`{ ok, message, details? }`); the setup page's test button runs it before sending anything, so a channel can be verified without an address on it.
- `onConfigChanged({ config, logger })` runs on EVERY pod after an admin saves the config (the platform broadcasts `notificationHooks.strategyConfigChanged`). Drop what you cached from the old config (an SMTP transport, a bot client).
- `dispose()` runs when the plugin is uninstalled. Close pools and sockets there.
- `send` returns a `NotificationDeliveryResult`. On a failure, name the kind with `failure`: `"retryable"` (the default), `"permanent"` (do not retry: bad credentials, a rejected payload) or `"recipient-gone"` (the person no longer exists on the channel). A retryable failure is sent again after 15 seconds, one minute and five minutes, from the queue, so do not retry inside `send`. `retryAfterMs` makes the platform wait at least that long; a channel that asks for more than an hour is not waited for. Before each retry the person's channel is resolved again, and a message that a newer one of the same thread has overtaken is dropped. A digest follows the same kinds with its own delays.
- A channel that only queues the message (a phone call) returns `{ ok: true, pending: true }`: nothing is written to the delivery log yet. When it knows the outcome it calls `report` of `deliveryReportServiceRef` with `{ notificationId, strategyQualifiedId, result, willRetry, durationMs }`, which writes the log entry and announces `notification.delivery.succeeded` or `notification.delivery.failed`. When the message was no longer needed and never sent, it reports `{ ok: true, notNeeded: "<why>" }`: nothing is announced, and `getDeliveryAttempts` returns the entry with `status: "success"` and the reason in `errorMessage`.

The vocabularies the platform may grow are open for the channel: `NotificationDigestReason` and `NotificationThreadEvent` can gain a value, so never write an exhaustive `switch` over them without a `default`.

### What a person receives on the channel

Each person chooses per channel whether it takes only on-call alerts or also what they follow, from which importance, and whether it is told when something is over. The platform applies that choice before `send` is called, so a strategy never filters itself. On-call alerts (`urgency: "page"`), test messages and transactional messages are never filtered.

Without a choice a channel gets everything. A channel that interrupts people, like a phone call, can start narrower with `defaultFilter`. It applies to everybody who has not chosen, including people who already use the channel. `defineNotificationStrategy` rejects an invalid value.

```ts
defaultFilter: {
  send: "on-call",          // or "everything"
  minImportance: "info",    // "info" | "warning" | "critical"
  includeRecoveries: false, // tell me when it is over
},
```

A channel cannot tell a recovery from its text. The sender says it with `stage` on `notifyFollowers` or `notifyUsers`: `"opened"`, `"update"` or `"over"`. Only `"over"` is left out by `includeRecoveries: false`. Set `"over"` only when everything the message is about is over; a flapping problem and a bundle that still holds something open are `"update"`. A message without a stage is delivered like any other, except that `notifyFollowers` takes a message that resolves its thread (`thread: { event: "resolve" }`) as `"over"`. A problem kind passes `stage: problemMessageStage({ message })` from `@checkstack/problems-common`. The stage reaches the strategy as `notification.stage`.

### Instructions

`adminInstructions`, `userInstructions` and a team destination's `instructions` are markdown `Text` (a string or a message reference). Name a field by its label ("Paste it into **Webhook URL**"), never by its place ("in the field above"), and start with the first step: the page has a title already. Pass a function when the text quotes a URL of this installation:

```typescript
adminInstructions: ({ publicBaseUrl }) =>
  `Set the app's Request URL to ${publicBaseUrl}/api/notification/interactions/notification-slack.slack`,
```

Platform code reads a strategy's admin config with
`strategyService.getStrategyConfig({ strategy })`, which infers the type from
the strategy's own `config` schema; there is no caller-chosen type parameter.

### The status of a channel

The channel list shows one of five states: **Not set up** (the config lacks something it needs), **Off**, **Working**, **Not working** with the reason of the last delivery, and **On, not used lately**. The platform reads the last deliveries of the past week for it. A config is set up when it is valid; when a valid config can still lack something (all fields optional, for example), say so with `isConfigured`:

```typescript
isConfigured: ({ config }) => Boolean(config.host && config.fromAddress),
```

## Notification Bulking and Subjects

A single backend event often affects many entities (e.g., an incident affecting three systems, a maintenance covering multiple services, a shared healthcheck failing across systems). Without coordination, each affected entity yields one notification per follower - the same message arriving 3× in the bell and 3× by email.

The notification system supports two complementary forms of de-duplication:

1. **Subject bulking** - one notification per recipient that lists every affected entity as a structured `subjects` array.
2. **Collapse keys** - multiple notifications sharing a `collapseKey` collapse into one card on the recipient's bell, with a `+N updates` chevron that expands to a chronological timeline.

Both are optional fields on `notifyFollowers` and on the `NotificationPayload` delivered to strategies.

### NotificationSubject

```typescript
// @checkstack/notification-common
interface NotificationSubject {
  /** Plugin-namespaced discriminator: "<pluginId>.<localKind>" */
  kind: string;
  /** Stable identifier within its kind */
  id: string;
  /** Human-readable display name */
  name: string;
  /** Optional deep link */
  url?: string;
  /** Optional health/status hint — drives the chip's status dot */
  status?: "healthy" | "unhealthy" | "degraded" | "unknown";
}
```

`kind` MUST be namespaced as `<pluginId>.<localKind>`. The schema rejects values that don't match this pattern. The frontend uses `kind` to look up an icon and label from the plugin-extensible **subject-kind registry**; unknown kinds fall back to a generic chip.

### CollapseKey

A free-form string; convention is `<pluginId>.<localKind>.<entityId>`. Notifications with the same `(userId, collapseKey)` collapse into a single card on the recipient's notification bell and notifications page. The newest entry is shown as the representative; older entries sit behind a `+N updates` chevron.

### Building subjects and collapse keys

To prevent kind/key clashes across plugins, never construct these strings by hand. Each domain's `*-common` package exports type-safe builders bound to its own `pluginMetadata`.

```typescript
// In catalog-common
import { createSubjectKindBuilder } from "@checkstack/notification-common";
import { pluginMetadata } from "./plugin-metadata";

export const createSystemSubject = createSubjectKindBuilder({ plugin: pluginMetadata, id: "system" });
export const createGroupSubject = createSubjectKindBuilder({ plugin: pluginMetadata, id: "group" });
```

```typescript
// In incident-common
import { createCollapseKeyBuilder } from "@checkstack/notification-common";
import { pluginMetadata } from "./plugin-metadata";

export const incidentCollapseKey = createCollapseKeyBuilder({ plugin: pluginMetadata, id: "incident" });
```

The builders bind the plugin id at module load, so renaming a plugin updates every produced kind/key automatically.

#### Built-in helpers

| Package | Helper | Output |
|---------|--------|--------|
| `@checkstack/catalog-common` | `createSystemSubject` | `kind: "catalog.system"` |
| `@checkstack/catalog-common` | `createGroupSubject` | `kind: "catalog.group"` |
| `@checkstack/incident-common` | `incidentCollapseKey(id)` | `"incident.incident.<id>"` |
| `@checkstack/maintenance-common` | `maintenanceCollapseKey(id)` | `"maintenance.maintenance.<id>"` |
| `@checkstack/anomaly-common` | `anomalyCollapseKey(systemId, fieldPath)` | `"anomaly.anomaly.<sys>.<field>"` |
| `@checkstack/healthcheck-common` | `healthProblemCollapseKey(problemId)` | `"healthcheck.check-problem.<id>"` |
| `@checkstack/dependency-common` | `dependencyUpstreamCollapseKey(systemId)` | `"dependency.upstream.<id>"` |

### Dispatching about many systems: `notifyFollowers`

For events that affect **multiple systems at once**, send ONE `notifyFollowers` call whose `about` lists every affected resource. The platform resolves the followers of all of them (and of their parents) and emits a single notification per recipient. See [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/) for targets, alert types and `about`.

```typescript
import {
  catalogRoutes,
  catalogSystemTarget,
  createSystemSubject,
} from "@checkstack/catalog-common";
import {
  incidentAlertType,
  incidentCollapseKey,
  incidentTarget,
} from "@checkstack/incident-common";
import { followRef } from "@checkstack/notification-common";
import {
  resolveRoute,
  configString,
  configNumber,
  configBoolean,
  secret,
  Versioned,
} from "@checkstack/common";

const subjects = affectedSystemIds.map((systemId) =>
  createSystemSubject({
    id: systemId,
    name: systemNames.get(systemId) ?? systemId,
    url: resolveRoute(catalogRoutes.routes.systemDetail, { systemId }),
  }),
);

await notificationClient.notifyFollowers({
  alertTypeId: incidentAlertType.id,
  about: [
    incidentAlertType.about(incidentTarget, incidentId, {
      parents: affectedSystemIds.map((id) => followRef(catalogSystemTarget, id)),
    }),
  ],
  title: `Incident reported: ${incidentTitle}`,
  body: `Incident **"${incidentTitle}"** has been reported.`,
  importance: "warning",
  action: { label: "View incident", url: incidentDetailPath },
  collapseKey: incidentCollapseKey(incidentId),
  subjects,
});
```

### Strategy obligation: render subjects natively

`subjects` is part of `NotificationPayload`, so every strategy `send()` receives it. **Strategies MUST render subjects in their native format** rather than ignoring them - otherwise the recipient loses context about what was actually affected. Reference renderings:

| Strategy | Native rendering |
|----------|------------------|
| SMTP (`wrapInEmailLayout`) | Card section under the body, one row per subject with a status glyph shape, the linked name and the status word |
| Slack | Block Kit attachment: header block, body, field sections, an "Affected" section with status emoji and linked names, a context line and an action button |
| Discord | Embed with a severity color, the title linking to the action, "Affected" and fact fields, a footer and a timestamp |
| Teams | Adaptive Card: severity-styled header, body, `FactSet`, "Affected" bullet list and an `Action.OpenUrl` button |
| Telegram | HTML message: bold title, severity emoji, bullet list with status emoji, inline-keyboard link button |
| Pushover | HTML subset (`html: 1`): bold labels, linked subject names, italic footer |
| Gotify / Webex / Backstage | Plain text (Gotify, Backstage) or markdown (Webex) with the same sections |

The fallback for text-only channels is `Affected:\n• Name (url)\n…` - never silent omission.

#### Shared render helpers

The bullet lists are single-sourced in `@checkstack/notification-common`
(`renderSubjectsAsPlainText`, `renderSubjectsAsHtml`, `renderSubjectsAsMarkup`);
channels reach them through their message format with `formatMessageSubjects`
from `@checkstack/notification-backend-api`. Use them instead of hand-rolling
the `subjects.map(...)` list so the fallback string, the status-emoji prefix,
and the "never silent omission" contract stay consistent across channels.

```typescript
import {
  formatMessageSubjects,
  markdownMessageFormat,
  plainTextMessageFormat,
} from "@checkstack/notification-backend-api";

// Plain-text channels (Gotify): "Affected:\nName (url)"
const text = formatMessageSubjects({
  format: plainTextMessageFormat,
  subjects: notification.subjects ?? [],
});
const message = text ? `${notification.title}\n\n${text}` : notification.title;

// Markdown channels (Webex): "**Affected:**\n- [Name](url)"
const md = formatMessageSubjects({
  format: markdownMessageFormat,
  subjects: notification.subjects ?? [],
  bullet: "-", // optional: override the default bullet
});

// Your own format (Slack mrkdwn links `<url|name>`): pass the format the
// channel declares as its `messageFormat`.
const slack = formatMessageSubjects({
  format: slackMessageFormat,
  subjects: notification.subjects ?? [],
});

// Embed a bare list with no heading (e.g. a Discord field already named "Affected"):
const value = formatMessageSubjects({ format, subjects, heading: null });
```

Both helpers return an empty string for an empty list (so callers can append
unconditionally), prefix the per-subject status emoji from `SUBJECT_STATUS_EMOJI`
when a subject carries a `status`, and fall back to the bullet otherwise.
Channels with a genuinely structured format (Teams `FactSet`, Pushover HTML)
keep their own framing and read `SUBJECT_STATUS_EMOJI` directly.

### Frontend kind registry

The notification frontend renders subjects as compact chips (`<NotificationSubjects>`). Each chip shows a kind-appropriate icon, name, and optional status dot. To bind icons + labels, plugins contribute a metadata-only extension to `SubjectKindSlot` from the `extensions` of their `createFrontendPlugin` call (no module-scope registration):

```typescript
import { Server, FolderTree } from "lucide-react";
import { SubjectKindSlot } from "@checkstack/notification-common";

extensions: [
  ext.metadata(SubjectKindSlot, {
    id: "subject-kind.system",
    metadata: { kind: `${pluginMetadata.pluginId}.system`, label: "System", icon: Server },
  }),
  ext.metadata(SubjectKindSlot, {
    id: "subject-kind.group",
    metadata: { kind: `${pluginMetadata.pluginId}.group`, label: "Group", icon: FolderTree },
  }),
],
```

Unknown kinds (e.g., emitted by a plugin not loaded in the current bundle) fall back to a generic chip with the subject's `name` - they never break rendering.

### References and time zone

`references` names the records a message is about for a channel that looks things up. They are never rendered. `timeZone` is the IANA zone the message's subject lives in (an on-call schedule's), for a recipient who saved none. The phone channel uses both.

```ts
await notificationClient.notifyFollowers({
  // ...
  references: [problemReference({ problemId: problem.id })],
});
```

### Rich content: fields, source, time and image

Besides `title`, `body`, `action` and `subjects`, a `NotificationPayload` can carry
optional structured content. Every field is optional, so existing senders keep working.

| Field | Meaning |
|-------|---------|
| `fields` | Up to 10 `{ name, value, inline? }` facts, shown as a table / fact list |
| `source` | Where the notification came from (for example `Incidents`), shown in the footer |
| `timestamp` | ISO time of the event; defaults to the dispatch time |
| `imageUrl` | An http(s) image or chart, rendered inline where the channel supports it |

`notifyFollowers` accepts `fields` and `imageUrl` and fills `source` and `timestamp`
itself. Strategies do not parse these by hand: call `toRichNotification` from
`@checkstack/notification-backend-api`, which validates and bounds everything once
(only http(s) links survive, subjects and fields are capped, severity and emoji are
resolved) and exports per-format escaping helpers.

```ts
import { toRichNotification, truncateText } from "@checkstack/notification-backend-api";

const rich = toRichNotification({ notification });
// rich.severity, rich.emoji, rich.link, rich.subjects, rich.fields, rich.source, rich.timestamp
```

Rules every renderer follows: escape untrusted text for the target syntax (Slack `<!channel>`,
Discord and Webex mentions, Telegram HTML, email HTML), never put a non-http(s) URL in a
link, stay within the channel's documented length limits by shrinking the body first, and
keep a plain-text fallback. Each renderer is a pure function with payload-snapshot,
escaping and truncation tests, so no test calls an external API.

### Collapse + expand on the frontend

The inbox is grouped on the server. `getNotificationThreads` returns pages of threads,
one per `collapseKey` (a notification without a key is its own thread), newest first, each
with the representative notification, the total `count`, the `unreadCount` and up to 25
members. Paging is over threads, so a thread is never split across pages and the counts are
exact. `NotificationBell` and `NotificationsPage` render the representative with a `+N updates`
chevron that expands `<CollapsedGroupTimeline>` (a note appears when a thread has more than
25 members).

"Mark as read" and "Delete" on a thread call `markAsRead({ threadKey })` and
`deleteNotificationThread({ threadKey })`, which act on every notification in the thread in a
single statement.

## Semantic Notification Body

Notifications use **semantic Markdown content** that strategies convert to their native format. This ensures content is authored once and renders appropriately across all channels.

### The Pattern

```typescript
// A backend plugin dispatching to the followers of a system. The client comes
// from `registerInit({ clients: { notification: NotificationApi } })`.
import { catalogSystemTarget, createSystemSubject } from "@checkstack/catalog-common";
import {
  healthStatusAlertType,
  healthProblemCollapseKey,
} from "@checkstack/healthcheck-common";

await notificationClient.notifyFollowers({
  alertTypeId: healthStatusAlertType.id,
  about: [healthStatusAlertType.about(catalogSystemTarget, systemId)],
  title: "Health check failed",
  body: "**System:** api-server\n\nThe system is now in **degraded** state.",
  importance: "critical",
  action: { label: "View system", url: systemUrl },
  // Every message about the same problem collapses into one card.
  collapseKey: healthProblemCollapseKey(problemId),
  // Renders as a chip in-app and a native rich element per strategy.
  subjects: [
    createSystemSubject({
      id: systemId,
      name: "API Server",
      url: systemUrl,
      status: "degraded",
    }),
  ],
});
```

A service caller may dispatch only alert types its own plugin owns; see [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/) for defining one.

### Conversion Utilities

The platform provides utilities for converting markdown to target formats:

| Utility | Output | Use Case |
|---------|--------|----------|
| `markdownToHtml({ markdown })` | HTML | Email body content |
| `markdownToPlainText({ markdown })` | Plain text | Gotify, fallback content |

A format of a single product (Slack mrkdwn) is not a platform utility: the
channel that needs it defines the converter and declares it as its
`messageFormat` (see "Message formats").

> [!IMPORTANT]
> `markdownToHtml()` sanitizes its output with an email-safe allow-list before
> returning. Notification bodies can carry operator- or user-influenced
> content, so the rendered HTML is stripped of `<script>`, `on*` event-handler
> attributes, and `javascript:`/`data:` URLs. Ordinary formatting (emphasis,
> lists, tables, code, headings, and `http`/`https`/`mailto` links) is
> preserved. You do not need to sanitize the result again.

```typescript
import {
  markdownToHtml,
  markdownToPlainText,
} from "@checkstack/notification-backend-api";

// Email strategy
const bodyHtml = markdownToHtml({ markdown: notification.body });

// Plain-text channel
const bodyText = markdownToPlainText({ markdown: notification.body });
```

### Embedding a user-authored update message

Incidents and maintenances append their latest free-text update to the
notification body. That text is **authored markdown** and must render as
markdown - a link the author wrote should arrive as a link, not as the raw
`[text](url)` source. Build the suffix with the shared helper so both domains
behave identically:

```typescript
import { buildUpdateMessageSuffix } from "@checkstack/notification-common";

const body =
  `Incident **"${title}"** has been ${actionText}.` +
  buildUpdateMessageSuffix({ message: latestUpdate });
```

`buildUpdateMessageSuffix` (backed by `sanitizeUpdateMessage`) normalizes the
message - strips non-whitespace control characters, collapses runs of blank
lines, bounds the length - and appends it as its **own markdown block**,
preserving the author's formatting and line structure. It deliberately does
**not** escape the markdown.

> [!IMPORTANT]
> Safety comes from the **renderer**, not from escaping the body. The only
> strategy that emits HTML is SMTP via `markdownToHtml`, whose allow-list drops
> active content; every other strategy renders markdown / mrkdwn / an adaptive
> card or flattens to plain text, none of which execute HTML. So never escape
> user text at the source to "defend" your strategy - render the body through
> the conversion utilities above and it is already safe. A strategy that injects
> `notification.body` into raw, unsanitized HTML is the bug to fix.

### Action Rendering

The `action` field provides a semantic call-to-action:

| Strategy | Rendering |
|----------|-----------|
| Email | Styled button with label and URL |
| Gotify | Appended as plain-text link |
| Slack | Block Kit button |
| Push | Deep link in notification tap |

## Layout Configuration

Rich-content strategies (email) can support admin-customizable layouts:

Declare the layout schema as [step 2](#2-define-configuration-schemas) shows and pass it as `layoutConfig: new Versioned({ version: 1, schema })`. The admin edits it on the channel's page, and `send` receives it as `layoutConfig`.

### Using wrapInEmailLayout()

The SMTP plugin's `wrapInEmailLayout()` (`plugins/notification-smtp-backend/src/email-layout.ts`) generates a responsive HTML email template. It belongs to the email channel, not to the platform: another email-style channel copies or depends on that plugin.

```typescript
import { wrapInEmailLayout } from "./email-layout";

const html = wrapInEmailLayout({
  title: notification.title,
  bodyHtml: markdownToHtml({ markdown: notification.body }),
  importance: notification.importance,  // Outlined label in the header
  action: notification.action,          // Renders as button
  // Admin-configurable branding:
  logoUrl: layoutConfig.logoUrl,
  primaryColor: layoutConfig.primaryColor,
  accentColor: layoutConfig.accentColor,
  footerText: layoutConfig.footerText,
});
```

**Features:**
- Porcelain chrome: an ink header with the Checkstack mark (or your logo), a flat card on the warm ground background (1px border, no shadow), cobalt links and one ink call-to-action button
- Responsive design (works on mobile) and compatible with major email clients
- Importance as an outlined header label: info is neutral gray, warning uses the degraded color and critical the down color
- Optional logo, a custom button color (`primaryColor` / `accentColor`, default ink) and footer links; links stay cobalt
- Email clients cannot read CSS variables: write literal hex colors in your own markup


## Strategy Interface

```typescript
interface NotificationStrategyBase<
  TConfig = unknown,
  TUserConfig = undefined,
  TLayoutConfig = undefined,
  TTeamAddress = undefined,
> extends RegistryDefinition<TConfig, NotificationChannelCapabilities> {
  /** Strategy ID (namespace-qualified at runtime) */
  id: string;

  /** Display name for UI (Text) */
  label: Text;

  /** Description (Text) */
  description?: Text;

  /** Lucide icon name in PascalCase */
  icon?: PluginIcon;

  /** Admin configuration schema */
  config: Versioned<TConfig>;

  /** The text format the channel renders (markdown, plain, html or your own) */
  messageFormat: NotificationMessageFormat;

  /** What the channel can do, declared (checked against the members you implement) */
  capabilities?: NotificationChannelCapabilities;

  /** Who may use the channel (description, or `unrestricted`) */
  access?: NotificationChannelAccess;

  /** Per-user configuration schema (optional) */
  userConfig?: Versioned<TUserConfig>;

  /** Admin layout configuration schema (optional, for rich strategies like email) */
  layoutConfig?: Versioned<TLayoutConfig>;

  /** What a person receives until they choose (default: everything) */
  defaultFilter?: ChannelFilter;

  /** Send a notification */
  send(
    context: NotificationSendContext<TConfig, TUserConfig, TLayoutConfig>
  ): Promise<NotificationDeliveryResult>;

  /** One native digest message (capabilities.digest) */
  sendDigest?(context: NotificationDigestSendContext<TConfig, TUserConfig, TLayoutConfig>): Promise<NotificationDeliveryResult>;

  /** A no-send configuration check (capabilities.connectionTest) */
  testConnection?(args: { config: TConfig; logger: Logger; signal?: AbortSignal }): Promise<ConnectionTestOutcome>;

  /** Whether the config has all it needs to send, for the status "Not set up" */
  isConfigured?(args: { config: TConfig }): boolean;

  /** Called on every pod after the admin saved the config */
  onConfigChanged?(args: { config: TConfig; logger: Logger }): void | Promise<void>;

  /** Called when the plugin is uninstalled */
  dispose?(): void | Promise<void>;

  /** Team destinations (see Team channels) */
  team?: NotificationTeamDestination<TConfig, TUserConfig, TTeamAddress>;

  /** Markdown instructions for admins (Text, or a function of the public base URL) */
  adminInstructions?: NotificationInstructions;

  /** Markdown instructions for users (Text, or a function of the public base URL) */
  userInstructions?: NotificationInstructions;
}

// How a person's contact is found; the requirement is in the type.
type NotificationStrategy<TConfig, TUserConfig, TLayoutConfig, TTeamAddress, TPersonalAddress> =
  NotificationStrategyBase<TConfig, TUserConfig, TLayoutConfig, TTeamAddress> &
    (
      | { contactResolution: { type: "identity" }; personal: NotificationPersonalChannel<TConfig, TPersonalAddress> }
      | { contactResolution: { type: "oauth-link" }; oauth: StrategyOAuthConfig<TConfig> }
      | { contactResolution: { type: "auth-email" } | { type: "user-config"; field: string } | { type: "custom"; resolve(args: { user: NotificationContactUser; preference: NotificationContactPreference | undefined }): MaybePromise<string | undefined> } }
    );
```

## OAuth Integration

Strategies that require OAuth linking (Microsoft Teams, ...) use the declarative `oauth` property together with `contactResolution: { type: "oauth-link" }` (the type requires it). The notification platform runs the whole flow; the channel only describes its provider.

### Automatic endpoints

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/api/notification/oauth/{strategyId}/callback` | GET | Handle the provider's redirect, exchange the code, store the tokens |

A person starts linking through the `getDeliveryOAuthUrl` procedure, which builds the provider's authorization URL from your config and a signed state; `unlinkDeliveryChannel` clears the stored tokens.

### StrategyOAuthConfig interface

Every function takes ONE typed object and may be async (read a secret, fetch a tenant document); every result is a typed object.

```typescript
interface StrategyOAuthConfig<TConfig = unknown> {
  /** Credentials, from the admin config. */
  client(args: { config: TConfig }): MaybePromise<{ clientId: string; clientSecret: string }>;

  /** Provider endpoints, from the admin config (tenant-specific URLs). */
  endpoints(args: { config: TConfig }): MaybePromise<{ authorizationUrl: string; tokenUrl: string }>;

  /** Scopes to request from the provider. */
  scopes: readonly string[];

  /**
   * Turn the token response into the linked account. Throw when the response
   * does not identify a person. Token fields default to the standard response
   * names (access_token, refresh_token, expires_in) when left out.
   */
  parseTokenResponse(args: { response: Record<string, unknown> }): {
    externalId: string;       // the person on the outside system; the channel's `contact`
    displayName?: string;     // "Connected as ..."
    accessToken?: string;
    refreshToken?: string;
    expiresInSeconds?: number;
  };
}
```

### Example: Microsoft Teams strategy

```typescript
import { z } from "zod";
import {
  markdownMessageFormat,
  type NotificationStrategy,
  type StrategyOAuthConfig,
} from "@checkstack/notification-backend-api";

const teamsConfigSchema = z.object({
  tenantId: configString({}).describe("Directory (tenant) ID"),
  clientId: configString({}).describe("Application (client) ID"),
  clientSecret: secret().max(4096).describe("Client secret"),
});

type TeamsConfig = z.infer<typeof teamsConfigSchema>;

const teamsStrategy: NotificationStrategy<TeamsConfig> = {
  id: "teams",
  label: "Microsoft Teams",
  description: "Send notifications via Microsoft Teams personal chat",
  icon: "MessageSquareMore",

  config: new Versioned({ version: 1, schema: teamsConfigSchema }),
  messageFormat: markdownMessageFormat,
  capabilities: { oauth: true },
  contactResolution: { type: "oauth-link" },

  oauth: {
    client: ({ config }) => ({
      clientId: config.clientId ?? "",
      clientSecret: config.clientSecret ?? "",
    }),
    scopes: ["openid", "profile"],
    endpoints: ({ config }) => {
      const tenantId = config.tenantId ?? "common";
      return {
        authorizationUrl: `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/authorize`,
        tokenUrl: `https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`,
      };
    },
    // The user's Microsoft object ID and name come from the ID token.
    parseTokenResponse: ({ response }) => {
      const claims = decodeIdTokenClaims({ idToken: response.id_token });
      if (!claims.oid) throw new Error("The response does not say who signed in");
      return { externalId: claims.oid, displayName: claims.name };
    },
  } satisfies StrategyOAuthConfig<TeamsConfig>,

  async send({ contact, notification, strategyConfig }) {
    // `contact` is the linked account's external id. Send with the channel's own
    // credentials (a bot): the platform does not hand you the person's token.
    return { ok: true };
  },
};
```

### Key benefits

1. **No endpoint registration**: the platform runs `/callback`, the signed state and the token storage.
2. **Config-aware, async-capable functions**: credentials and tenant URLs come from the admin settings, never from module-scoped variables.
3. **Typed results**: `parseTokenResponse` returns the account (id, display name, tokens) as one object instead of four extractor functions.
4. **Type-enforced**: `oauth-link` requires `oauth`, so a strategy cannot declare the link and forget the provider.

### State signing and return URLs

The `state` parameter the platform sends to the provider is signed and
expiring. It binds the flow to the user who started it and to the strategy,
and it is verified on the callback before any token is stored:

- The state is an HMAC-signed payload (keyed from `BETTER_AUTH_SECRET`, falling
  back to `ENCRYPTION_MASTER_KEY`) with a random nonce and a 10 minute expiry.
  A forged, tampered or expired state is rejected.
- The callback request must carry the browser session of the user in the state.
  Without a session, or with another user's, nothing is linked and no code is
  exchanged: the browser returns to `returnUrl` with an `?error=` that says to
  sign in and start again. The sign-in callback of a `personal` channel follows
  the same rule.
- `returnUrl` must be a same-site relative path (a single leading `/`, no `//`,
  no backslash, no control characters, same origin after resolution). Anything
  else falls back to `/settings/notifications`.

The helpers are exported by `@checkstack/backend-api` for reuse by any plugin that runs an OAuth round trip of its own:

```ts
import {
  signOAuthState,
  verifyOAuthState,
  sanitizeOAuthReturnUrl,
} from "@checkstack/backend-api";

const state = signOAuthState({
  userId,
  returnUrl,
  purpose: `my-plugin:${integrationId}`,
  defaultReturnUrl: "/settings",
});

// Later, in the callback: undefined means reject.
const verified = verifyOAuthState({
  state,
  purpose: `my-plugin:${integrationId}`,
  defaultReturnUrl: "/settings",
});
```

### OAuth Flow Sequence

```mermaid
sequenceDiagram
    participant User
    participant Frontend
    participant Platform as Notification Backend
    participant Provider as OAuth Provider

    User->>Frontend: Click "Connect"
    Frontend->>Platform: getDeliveryOAuthUrl({ strategyId })
    Note over Platform: Build auth URL using strategy.oauth
    Platform->>Frontend: The provider's authorization URL
    Frontend->>Provider: Open that URL
    Provider->>User: Show consent screen
    User->>Provider: Grant access
    Provider->>Platform: GET /oauth/{strategyId}/callback?code=...&state=...
    Note over Platform: Verify signed state (+ session user)
    Note over Platform: Exchange code for tokens
    Platform->>Platform: Store tokens + externalId
    Platform->>Frontend: Redirect with success
    Frontend->>User: Show "Connected"
```

## Strategy Instructions

Strategies can provide markdown-formatted setup guides (`Text`, or a function of the installation's public base URL) that display in the configuration UI:

### Admin Instructions

Shown when administrators configure the strategy in the global settings:

```typescript
const smtpStrategy: NotificationStrategy = {
  // ...
  adminInstructions: `
1. Enter your SMTP server **hostname** and **port**
2. Provide authentication credentials
3. Set the sender email address

> **Tip**: For Gmail, use \`smtp.gmail.com\` port 587.
`.trim(),
};
```

### User Instructions

Shown when users configure their personal settings (for `oauth-link`, `user-config` or `custom` contact resolution):

```typescript
const telegramStrategy: NotificationStrategy = {
  // ...
  contactResolution: { type: "user-config", field: "chatId" },
  userInstructions: `
Click **Connect** to link your Telegram account.
`.trim(),
};
```

## User preferences

The platform stores each person's settings for your channel encrypted in the config store. Before `send` it migrates and validates them with your `userConfig` schema. A strategy without a `userConfig` receives `undefined`.

### Contact Resolution Flow

1. Strategy declares `contactResolution` type
2. Platform resolves contact based on type:
   - `auth-email`: Query user's email from auth system
   - `user-config`: The named `field` of the person's saved channel settings
   - `oauth-link`: The external ID of the account the person linked
   - `identity`: The person's active identity for the channel (one batched query per fan-out)
3. Skip user if contact cannot be resolved

## Backend-to-backend sending

Backends send through the notification RPC client (`NotificationApi` from `@checkstack/notification-common`), declared in `registerInit({ clients: { notification: NotificationApi } })` or reached through `rpcClient.forPlugin(NotificationApi)`. Three procedures deliver through strategies:

- `notifyFollowers` - the normal path: one notification of an alert type to everyone who follows the resources it is about (see [Dispatching about many systems](#dispatching-about-many-systems-notifyfollowers)).
- `sendTransactional` - a direct message to ONE user through every enabled strategy that can resolve a contact for them, except the channels that person switched off. It bypasses follows and creates no in-app inbox entry. `delivery: "scheduled"` also keeps to their quiet hours and digests (automations use it). `delivery: "account"` is for mail of the account itself, for service callers only: it always reaches the account email, and otherwise only channels the person confirmed as theirs, never an address somebody typed in.
- `sendRawEmail` - service-only: an email to a raw address with no account (status page subscribers), through every enabled email strategy, with a mandatory unsubscribe link.

```typescript
// Transactional message to one user (password reset, sign-in codes, ...)
await notificationClient.sendTransactional({
  userId: user.id,
  delivery: "account",
  notification: {
    title: "Password reset request",
    body: "You requested to reset your password. This link expires in 1 hour.",
    action: { label: "Reset password", url: resetUrl },
  },
});

// Email to an address without an account (service callers only)
await rpcClient.forPlugin(NotificationApi).sendRawEmail({
  to: "subscriber@example.com",
  subject: "Incident update: API degraded",
  body: "The API is degraded. We are investigating.",
  unsubscribeUrl,
});
```

Both return `deliveredCount` and a per-strategy `results` array; a strategy without a contact or configuration is reported there, not thrown.

## Best Practices

### 1. Guard user-supplied URLs against SSRF

If your strategy POSTs to a URL that comes from user or admin config (a webhook
URL, a self-hosted server URL), that URL is an SSRF vector: a user can point it
at `http://169.254.169.254/` (cloud metadata) or the loopback interface to
exfiltrate credentials or reach process-local services. Defend in depth with the
shared helpers from `@checkstack/notification-backend-api`:

```typescript
import {
  createWebhookFetch,
  postJson,
  urlHostForLog,
  validateWebhookUrl,
} from "@checkstack/notification-backend-api";

async send({ userConfig, notification, logger }) {
  const url = userConfig?.webhookUrl;
  if (!url) return { ok: false, error: "No URL configured" };

  // 1. Pre-flight: reject a URL that resolves to a blocked exfil/pivot target
  //    (loopback, cloud-metadata, link-local, IPv6 ULA) BEFORE any request is
  //    sent. Internal RFC1918 hosts are ALLOWED (see policy below).
  const validation = await validateWebhookUrl({ url });
  if (!validation.ok) {
    // Log the host only: the rest of a webhook URL is a credential.
    logger.warn(`Blocked delivery to ${urlHostForLog({ url })}: ${validation.error}`);
    // `failure` is "retryable" when the name did not resolve, "permanent" when
    // the address is refused.
    return { ok: false, error: validation.error, failure: validation.failure };
  }

  // 2. Deliver through the pinned egress: it re-validates the host, connects
  //    to exactly the validated IP (no DNS-rebind window), and fails closed
  //    on any 3xx so a receiver cannot redirect to a blocked host.
  const result = await postJson({
    url,
    body: buildPayload(notification),
    fetchImpl: createWebhookFetch({ logger }),
    serviceName: "MyChannel",
    logger,
  });
  return result.ok ? { ok: true } : { ok: false, error: result.error };
}
```

Both steps are required together: the pre-flight blocks the original host with
an operator-friendly error, and `createWebhookFetch` closes the DNS-rebind and
redirect-follow bypasses. It also stops reading an answer after 1 MiB
(`maxResponseBytes`); use `readErrorText({ response })` for an error body you read
yourself. The built-in Webhook, Discord, Slack, Gotify, and
Backstage channels all use this pattern. Strategies that POST to a hard-coded
host (e.g. Pushover, Telegram, Teams, Webex) do not need it.

For tests, `createWebhookFetch({ logger, lookupFn, fetchImpl })` accepts a DNS
stub and a `fetch` stub, so a strategy that takes them as an `egress` option can
be exercised without real DNS or network access. Do not inject `fetchImpl` in
production: it opts out of the pinned transport.

**Denylist policy.** `validateWebhookUrl` blocks only the classic
exfiltration / pivot targets: the loopback interface (`127.0.0.0/8`, `::1/128`),
the `0.0.0.0/8` "this host" alias, the cloud-metadata + link-local ranges, and
IPv6 ULA. Internal RFC1918 ranges (`10/8`, `172.16/12`, `192.168/16`) and CGNAT
(`100.64/10`) are deliberately **allowed**, because a self-hosted internal
Gotify / Backstage / webhook receiver on a private network is a legitimate,
common target.

### 2. Use Versioned Configurations

Always use `Versioned<T>` for config schemas to support future migrations:

```typescript
const configV1 = z.object({ host: z.string() });
const configV2 = z.object({ host: z.string(), timeout: z.number() });

const config = new Versioned({
  version: 2,
  schema: configV2,
  migrations: migrationChain<z.infer<typeof configV1>>().step({
    fromVersion: 1,
    toVersion: 2,
    description: "Add timeout field",
    migrate: (data) => ({ ...data, timeout: 30000 }),
  }),
});
```

### 3. Handle errors gracefully

Return descriptive error messages for debugging:

```typescript
async send(context) {
  try {
    await sendEmail(context);
    return { ok: true };
  } catch (error) {
    // extractErrorMessage from @checkstack/common
    return { ok: false, error: extractErrorMessage(error) };
  }
}
```

### 4. Use Factory Functions for Specialized Fields

Use platform factory functions for specialized UI and validation:

```typescript
const config = z.object({
  // Secrets: rendered as password inputs, encrypted at rest
  apiKey: secret().max(4096).describe("API key for service"),
  
  // Colors: rendered as color picker, validated as hex
  brandColor: configString({ "x-color": true }).default("#1f2937").describe("Button color"),
  accentColor: configString({ "x-color": true }).optional().describe("Optional accent"),
});
```

### 5. Provide user-friendly icons

`icon` is the name of a [Lucide icon](https://lucide.dev/icons) in PascalCase, for example `"Mail"` or `"MessageSquareMore"`.

## Test it

Test `send` with a typed context. A delivery that the outside service refuses is a result, not an exception:

```ts
import { expect, it } from "bun:test";
import { createMockLogger } from "@checkstack/test-utils-backend";
import { gotifyStrategy } from "./strategy";

it("reports a refused delivery instead of throwing", async () => {
  const result = await gotifyStrategy.send({
    user: { userId: "u1" },
    contact: "token",
    notification: { title: "Down", body: "API is down", importance: "critical", type: "health" },
    strategyConfig: { serverUrl: "http://169.254.169.254" }, // blocked before any request
    userConfig: { appToken: "token" },
    layoutConfig: undefined,
    logger: createMockLogger(),
  });
  expect(result.ok).toBe(false);
});
```

`scripts/notification-channel-contract.test.ts` checks the channels that ship with the platform.

## See Also

- [Team channels](/checkstack/developer-guide/backend/notifications/team-channels/): serve a team's shared destination with the optional `team` field
- [Plugin Development](/checkstack/developer-guide/backend/plugins/)
- [Configuration Service](/checkstack/developer-guide/backend/config-service/)
- [Versioned Configs](/checkstack/developer-guide/backend/versioned-configs/)
- [Config Schemas (Frontend)](/checkstack/developer-guide/frontend/config-schemas/)
- [Signals](/checkstack/developer-guide/backend/signals/)
