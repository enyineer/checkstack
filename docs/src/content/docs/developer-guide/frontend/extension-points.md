---
title: "Extension Points and Strategies"
description: "Slot-based extension points that let plugins provide pluggable implementations for core functionality via the strategy pattern."
---

## Overview

Extension points enable plugins to provide **pluggable implementations** for core functionality. They follow the **Strategy Pattern**, allowing different implementations to be swapped at runtime.

> [!TIP]
> Looking for a specific slot or extension point? The generated [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) lists every frontend slot and backend extension point with its id, owning package, context or interface and a usage example. It is rebuilt from the source with `bun run generate:extension-catalog`, so it never drifts.

## Core Concepts

### Extension Point

A backend extension point is a typed reference created with `createExtensionPoint` (or `createSingleOwnerExtensionPoint` when only one plugin may contribute). `T` is the **handle** a contributing plugin gets back from `env.getExtensionPoint(ref)`; the owning plugin builds that handle per contributor, so every method is already bound to the calling plugin. The definition lives in [`core/backend-api/src/extension-point.ts`](https://github.com/enyineer/checkstack/blob/main/core/backend-api/src/extension-point.ts):

```typescript
interface ExtensionPoint<T> {
  id: string;
  /** Set by createSingleOwnerExtensionPoint: a second contributor fails boot. */
  singleContributor?: boolean;
  /** Services whose consumers must wait for the contributors. */
  initBeforeConsumersOf?: ServiceRef<unknown>[];
  T: T; // phantom type for type safety
}

function createExtensionPoint<T>(
  id: string,
  options?: { initBeforeConsumersOf?: ServiceRef<unknown>[] },
): ExtensionPoint<T>;
```

### Strategy

A strategy is one **entry** contributed to an extension point's registry (a health-check strategy, a notification channel, an integration provider, ...). Most registries share the base shape `RegistryDefinition` from `@checkstack/common` ([`core/common/src/registry-definition.ts`](https://github.com/enyineer/checkstack/blob/main/core/common/src/registry-definition.ts)) and extend it with what is specific to their kind:

```typescript
interface RegistryDefinition<TConfig = unknown> {
  id: string; // persisted: never change it once shipped
  label: Text; // sentence-case name people see
  description?: Text;
  icon?: LucideIconName;
  config: Versioned<TConfig>; // stored config: schema, version and migrations
}
```

The `config` is a `Versioned` from `@checkstack/backend-api` (`new Versioned({ version, schema, migrations? })`); see [Versioned configurations](/checkstack/developer-guide/backend/versioned-configs/). Authentication strategies are the exception and use their own shape, described below.

## Backend Extension Points

### HealthCheckStrategy

A health-check strategy is a kind of check (HTTP, TCP, SQL, ...). It does not decide health itself: it opens a connection (`createClient`) and returns a transport client, and the platform runs the check's collectors and assertions on it. Implement a strategy by extending `HealthCheckStrategyBase` from `@checkstack/backend-api`, which validates the stored config against your `config` schema before your `connect` runs.

#### Interface

The full interface is `HealthCheckStrategy` in [`core/backend-api/src/health-check.ts`](https://github.com/enyineer/checkstack/blob/main/core/backend-api/src/health-check.ts). Its main members:

```typescript
interface HealthCheckStrategy<TConfig, TClient, TResult, TAggregatedFields>
  extends RegistryDefinition<TConfig> {
  // From RegistryDefinition: id, label, description?, icon?, config (Versioned)
  category?: string;
  setupInstructions?: string;
  templates?: ReadonlyArray<StrategyTemplate>;
  result?: Versioned<TResult>;
  aggregatedResult: VersionedAggregated<TAggregatedFields>;
  createClient(
    config: unknown,
    options?: HealthCheckClientOptions,
  ): Promise<ConnectedClient<TClient>>;
  mergeResult(
    existing: Record<string, unknown> | undefined,
    newRun: HealthCheckRunForAggregation<TResult>,
  ): Record<string, unknown>;
}
```

#### Registering a health check strategy

Register strategies (and their collectors) from `init` through `healthCheckStrategyExtensionPoint`:

```typescript
import {
  createBackendPlugin,
  healthCheckStrategyExtensionPoint,
  healthCheckCollectorExtensionPoint,
} from "@checkstack/backend-api";
import { TcpHealthCheckStrategy } from "./strategy";
import { BannerCollector } from "./banner-collector";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        env
          .getExtensionPoint(healthCheckStrategyExtensionPoint)
          .register(new TcpHealthCheckStrategy());
        env
          .getExtensionPoint(healthCheckCollectorExtensionPoint)
          .register(new BannerCollector());
      },
    });
  },
});
```

See [Health check strategy development](/checkstack/developer-guide/backend/healthchecks/strategies/) for a full walkthrough and [`plugins/healthcheck-tcp-backend`](https://github.com/enyineer/checkstack/blob/main/plugins/healthcheck-tcp-backend/src/strategy.ts) for a complete strategy.

### NotificationStrategy

A notification strategy is a delivery channel (email, Slack, Gotify, ...). It extends `RegistryDefinition` and is registered through `notificationStrategyExtensionPoint`, which is exported by `@checkstack/notification-backend` (not `@checkstack/backend-api`). The registry qualifies the id with your plugin id, so `gotify` in `notification-gotify` becomes `notification-gotify.gotify`.

#### Interface

The full interface is `NotificationStrategy` in [`core/backend-api/src/notification-strategy.ts`](https://github.com/enyineer/checkstack/blob/main/core/backend-api/src/notification-strategy.ts). Its main members:

```typescript
interface NotificationStrategy<
  TConfig = unknown,
  TUserConfig = undefined,
  TLayoutConfig = undefined,
  TTeamAddress = undefined,
  TPersonalAddress = unknown,
> extends RegistryDefinition<TConfig> {
  // From RegistryDefinition: id, label, description?, icon?, config (admin settings)
  userConfig?: Versioned<TUserConfig>; // per-user settings, e.g. an app token
  layoutConfig?: Versioned<TLayoutConfig>; // admin branding for rich layouts
  contactResolution: NotificationContactResolution;
  personal?: NotificationPersonalChannel<TConfig, TPersonalAddress>;
  oauth?: StrategyOAuthConfig<TConfig>; // for contactResolution "oauth-link"
  team?: NotificationTeamDestination<TConfig, TUserConfig, TTeamAddress>;
  interactions?: NotificationInteractionHandler<TConfig>;
  adminInstructions?: string; // markdown shown on the admin config card
  userInstructions?: string; // markdown shown on the user channel card

  send(
    context: NotificationSendContext<TConfig, TUserConfig, TLayoutConfig>,
  ): Promise<NotificationDeliveryResult>;
  sendDigest?(
    context: NotificationDigestSendContext<TConfig, TUserConfig, TLayoutConfig>,
  ): Promise<NotificationDeliveryResult>;
}

type NotificationContactResolution =
  | { type: "auth-email" }
  | { type: "auth-provider"; provider: string }
  | { type: "user-config"; field: string; fallbackToEmail?: boolean }
  | { type: "oauth-link" }
  | { type: "identity" };

interface NotificationDeliveryResult {
  success: boolean;
  externalId?: string;
  threadRoot?: NotificationThreadRef;
  error?: string;
  retryAfterMs?: number;
}
```

`send` receives `{ user, contact, notification, strategyConfig, userConfig, layoutConfig, logger }`. Report a failed delivery by returning `{ success: false, error }` rather than throwing.

#### Example: Gotify

Condensed from [`plugins/notification-gotify-backend/src/index.ts`](https://github.com/enyineer/checkstack/blob/main/plugins/notification-gotify-backend/src/index.ts). The admin configures the server URL, each user enters their own app token:

```typescript
import { z } from "zod";
import {
  createBackendPlugin,
  configString,
  secret,
  Versioned,
  type NotificationStrategy,
} from "@checkstack/backend-api";
import {
  notificationStrategyExtensionPoint,
  postJson,
  createWebhookFetch,
  validateWebhookUrl,
  buildPlainTextMessage,
} from "@checkstack/notification-backend";
import { pluginMetadata } from "./plugin-metadata";

const gotifyConfigSchema = z.object({
  serverUrl: configString({}).url().max(2048).describe("Gotify server URL"),
});
const gotifyUserConfigSchema = z.object({
  appToken: secret().max(512).describe("Gotify application token"),
});

const gotifyStrategy: NotificationStrategy<
  z.infer<typeof gotifyConfigSchema>,
  z.infer<typeof gotifyUserConfigSchema>
> = {
  id: "gotify",
  label: "Gotify",
  description: "Send notifications via Gotify self-hosted server",
  icon: "Bell",
  config: new Versioned({ version: 1, schema: gotifyConfigSchema }),
  contactResolution: { type: "user-config", field: "appToken" },
  userConfig: new Versioned({ version: 1, schema: gotifyUserConfigSchema }),

  async send({ userConfig, notification, strategyConfig, logger }) {
    if (!userConfig?.appToken) {
      return { success: false, error: "User has not configured their Gotify app token" };
    }
    const serverUrl = strategyConfig.serverUrl.replace(/\/$/, "");
    const url = `${serverUrl}/message?token=${encodeURIComponent(userConfig.appToken)}`;

    // The URL is user-supplied: refuse internal addresses before sending.
    const validation = await validateWebhookUrl({ url });
    if (!validation.ok) return { success: false, error: validation.error };

    const result = await postJson({
      url,
      body: {
        title: notification.title,
        message: buildPlainTextMessage({ notification }),
        priority: notification.importance === "critical" ? 10 : 5,
      },
      fetchImpl: createWebhookFetch({ logger }),
      serviceName: "Gotify",
      logger,
    });
    return result.ok ? { success: true } : { success: false, error: result.error };
  },
};

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        env.getExtensionPoint(notificationStrategyExtensionPoint).register(gotifyStrategy);
      },
    });
  },
});
```

See [Notification strategies](/checkstack/developer-guide/backend/notifications/strategies/) for contact resolution, OAuth linking, layouts and digests.

### AuthStrategy

An authentication strategy adds a sign-in method (GitHub, LDAP, SAML, ...). Unlike the other registries it does **not** extend `RegistryDefinition`: it carries `displayName`, `configVersion`, `configSchema` and `migrations` directly. Register it through `authStrategyExtensionPoint`, which is exported by `@checkstack/auth-backend`. At registration the auth plugin rejects a config schema with required fields that have no default and any unbounded or undescribed field, and fails boot when the migration chain does not reach `configVersion`.

#### Interface

The full interface is `AuthStrategy` in [`core/backend-api/src/auth-strategy.ts`](https://github.com/enyineer/checkstack/blob/main/core/backend-api/src/auth-strategy.ts):

```typescript
interface AuthStrategy<Config = unknown> {
  id: string; // e.g. "github", "ldap"
  displayName: string;
  description?: string;
  icon?: IconName; // a lucide icon or a vendored brand icon, e.g. "Github"
  configVersion: number;
  configSchema: z.ZodType<Config>;
  migrations?: AuthStrategyMigrationChain<Config>;
  /** true for sign-up forms (credentials); false when users are created on first sign-in */
  requiresManualRegistration: boolean;
  adminInstructions?: string;
  clientFlow?: AuthClientFlow; // defaults to "oauth" for non-credential strategies
  supportsLinkIntent?: boolean; // the strategy honors Connect from the profile page
}

type AuthClientFlow =
  | { type: "oauth" } // better-auth social provider, keyed by the strategy id
  | { type: "redirect"; target: string }
  | {
      type: "form";
      target: string;
      fields: Array<{
        name: string;
        label: string;
        type: "text" | "password";
        placeholder?: string;
      }>;
    }
  | { type: "credential" }; // the built-in credential flow
```

#### Example: GitHub OAuth

From [`plugins/auth-github-backend/src/index.ts`](https://github.com/enyineer/checkstack/blob/main/plugins/auth-github-backend/src/index.ts) (the v1 to v2 migration is left out). An `oauth` strategy only describes its config; the auth plugin hands it to the better-auth social provider with the same id:

```typescript
import { z } from "zod";
import { createBackendPlugin, secret, type AuthStrategy } from "@checkstack/backend-api";
import { authStrategyExtensionPoint } from "@checkstack/auth-backend";
import { pluginMetadata } from "./plugin-metadata";

const githubConfigV2 = z.object({
  clientId: secret().max(512).describe("GitHub OAuth App Client ID").optional(),
  clientSecret: secret().max(1024).describe("GitHub OAuth App Client Secret").optional(),
});

const githubStrategy: AuthStrategy<z.infer<typeof githubConfigV2>> = {
  id: "github",
  displayName: "GitHub",
  description: "Sign in with GitHub",
  icon: "Github",
  configVersion: 2,
  configSchema: githubConfigV2,
  requiresManualRegistration: false,
  clientFlow: { type: "oauth" },
};

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        env.getExtensionPoint(authStrategyExtensionPoint).register(githubStrategy);
      },
    });
  },
});
```

#### Strategies that create users themselves

A `form` or `redirect` strategy (LDAP, SAML) authenticates the person in its own HTTP handler and then creates or updates the user through the auth plugin's service procedure `upsertExternalUser`. Never write users yourself: `upsertExternalUser` enforces the platform's registration setting (it refuses with "Registration is disabled" when sign-up is off), links identities safely and syncs directory roles. Declare the auth client in `registerInit` and call it from your handler, as [`plugins/auth-ldap-backend/src/index.ts`](https://github.com/enyineer/checkstack/blob/main/plugins/auth-ldap-backend/src/index.ts) does:

```typescript
import { coreServices } from "@checkstack/backend-api";
import { authStrategyExtensionPoint } from "@checkstack/auth-backend";
import { AuthApi } from "@checkstack/auth-common";

env.registerInit({
  clients: { auth: AuthApi },
  deps: { rpc: coreServices.rpc, logger: coreServices.logger },
  init: async ({ clients: { auth: authClient }, rpc }) => {
    env.getExtensionPoint(authStrategyExtensionPoint).register(ldapStrategy);

    rpc.registerHttpHandler(async (req: Request) => {
      // ... authenticate against the directory, then:
      const result = await authClient.upsertExternalUser({
        email,
        name,
        providerId: "ldap",
        accountId: username,
        password: hashedRandomPassword,
        autoUpdateUser: true,
        syncRoles,
        managedRoleIds,
        linkIntent,
        emailIsPlaceholder,
      });
      if (result.outcome === "link-pending") {
        // Unknown identity with an existing user's email: waits for approval.
      }
      // ... then mint a session with authClient.createSession(...)
    }, "/ldap/login"); // served at /api/auth-ldap/ldap/login, the clientFlow target
  },
});
```

`upsertExternalUser` and `createSession` are restricted to `auth-*` plugins by service scope. See [Backend service communication](/checkstack/developer-guide/backend/services/) for the RPC client.

## Frontend Extension Points

### Slots

Slots allow plugins to inject UI components into predefined locations. Plugins can either:
1. Register extensions to **core slots** defined in `@checkstack/frontend-api`
2. Register extensions to **plugin-defined slots** exported from plugin common packages

#### Core Slots (from `@checkstack/frontend-api`)

Core slots are defined using the `createSlot` utility and exported as `SlotDefinition` objects:

```typescript
import {
  DashboardSlot,
  ShellHeadlessSlot,
  TopBarActionsSlot,
  UserMenuItemsSlot,
} from "@checkstack/frontend-api";
```

The app shell (sidebar, top bar, breadcrumb row, right panel) is filled
through the shell slots listed in
[App shell](/checkstack/developer-guide/frontend/app-shell/#shell-slots). Mount
headless components on `ShellHeadlessSlot` and top bar controls on
`TopBarActionsSlot`.

##### Start-page sections are dashboard widgets

A `DashboardSlot` extension is a section of the start page. The dashboards plugin also offers every such section as a **widget** that users place on any dashboard, including the ones they pin to Home. Describe the section in its metadata so the widget picker can label it; all fields are optional:

```typescript
ext.dashboardWidget({
  id: "dashboard.queues", // becomes "myplugin.dashboard.queues"; also the saved widget id
  priority: 25, // position in the built-in home layout
  title: "Queue backlog",
  description: "Queues with messages waiting",
  icon: ListOrdered,
  defaultSize: { w: 24, h: 8 }, // 24-column grid, 30px rows
  reads: [queueContract.getStats], // the widget is hidden from callers who cannot read it
  load: () => import("./QueueBacklogSection").then((m) => ({ default: m.QueueBacklogSection })),
})
```

A widget is sized to its content on view, so render nothing (return `null`) when there is nothing to show and it takes no space.

##### Home sections

Home (`/`) is a stack of **sections** in two bands, contributed through `HomeSectionSlot` (`@checkstack/frontend-api`). The **top band** (the default) is always shown, stacked by `order` under the `HomeTopSlot` cards: triage's verdict and "Needs attention" (`triage`, order 0). The **lower band** (`band: "lower"`) follows: the sections fold to ONE line while Home is "red" (any Down or Degraded system, or an active incident) and the user may hide them from Customize home. The dashboards plugin fills it with the dashboards the user pinned (`pinned-dashboards`).

```typescript
import { extensionScope, HomeSectionSlot } from "@checkstack/frontend-api";

const ext = extensionScope(pluginMetadata);

ext.slot(HomeSectionSlot, {
  id: "home.on-call",
  // The section's main content read: a caller who may not read it gets no section.
  reads: [onCallContract.listRotas],
  // Lower `order` comes first; leave room between sections.
  // `gate` (optional) hides the section from visitors who do not pass it.
  metadata: {
    id: "on-call",
    order: 250,
    band: "lower", // "top" (default) never collapses or hides
    title: "On call", // the collapsed row and the Customize home menu
    // hideable: true by default for the lower band
  },
  load: () => import("./OnCallSection").then((m) => ({ default: m.OnCallSection })),
});

// The section gets a context: render ONE row while collapsed.
export function OnCallSection({ collapsed, expand }: HomeSectionContext) {
  const read = client.listRotas.useGatedQuery();
  if (read.state !== "ready" || read.data.length === 0) return null;
  if (collapsed) {
    return (
      <CollapsedSectionRow
        title="On call"
        summary={`${read.data.length} rotas`}
        onExpand={expand}
      />
    );
  }
  return (
    <SectionCard title="On call" action={<SectionCardAction to="/on-call">Open</SectionCardAction>}>
      <SectionCardList>
        {read.data.map((rota) => (
          <SectionCardRow key={rota.id} to={rota.href} title={rota.name} trailing={rota.who} />
        ))}
      </SectionCardList>
    </SectionCard>
  );
}
```

`HomeSectionContext` is `{ collapsed: boolean; expand: () => void }` (`expand` is referentially stable). A collapsed section renders its `title`, a short summary it computes itself and an expand chevron (`CollapsedSectionRow` in `@checkstack/ui`), and still renders nothing when it has nothing to say. Orders in use: Get started 10, triage 0 (top band), coverage gaps 400, announcements 500, welcome tour 510, dashboards 520.

Home exposes its state through hooks of `@checkstack/frontend-api`, so a section never imports the triage plugin:

| Hook | Does |
| --- | --- |
| `useHomeAttention()` / `useReportHomeAttention()` | Is Home red (`{ red, loaded }`)? Triage reports its Down / Degraded groups; a filler that shows an active incident reports `{ red: true, loaded: true }` through `useReportHomeAttention()` (or `useReportHomeAttentionState(state)`). Several reporters combine: red when any is red. A report disappears when its component unmounts. |
| `useHomeLastVisit()` | `{ loaded, previousVisitAt }`: the visit BEFORE this one (Home stamps the current visit when it opens, but this value stays the previous one for the whole visit). For "changed since your last visit". |
| `useHomeLayout()` | `{ loaded, hiddenSections, setHiddenSections }`: what the user hid. The shell reads it. |

Two more slots: `HomeAttentionInsertSlot` is rendered by triage between the verdict bar and "Needs attention" (a filler renders one compact line, such as the open incidents line, or nothing); `HomeVerdictWarningSlot` holds warning chips inside the verdict bar (the queue plugin fills it with "Queue lag").

A section renders through the shared frame, `SectionCard` from `@checkstack/ui`, which owns the heading (an `h2`), and returns `null` when it has nothing to show, so it takes no space. The frame gives every section the same look: an opaque bordered card, one header (optional icon, the title at one size, an optional badge, an optional one-line `meta`, and ONE right-aligned `action`), then the body. Build the body from the frame's parts instead of your own markup:

| Part | Use it for |
| --- | --- |
| `SectionCardList` + `SectionCardRow` | Every list. A row has a `title`, `secondary` text, `trailing` meta, an optional `status` dot or `leading` content, and becomes a link with `to` or a button with `onClick`. Controls such as move or unpin go in `actions` as `SectionCardIconButton`s (the `label` is required). |
| `SectionCardBlock` / `SectionCardSubheading` | A sub-heading inside a section ("Recurring"). |
| `SectionCardMessage` | One muted line for an empty part, or `tone="error"` for a failed read (with a "Retry" `SectionCardAction`). An error is never worded as empty. |
| `SectionCardAction` | The one action style: a link-coloured text action. A router link with `to`, else a button. Use it in the header `action`, the `footer`, and messages. |
| `SectionCardSkeleton` | The loading form: the same header over skeleton rows of the real row height, so the data arriving moves nothing. |
| `CollapsedSectionRow` | The collapsed one-line form, with the same footprint as the header. |

Use `variant="group"` when the content brings its own frames (a pinned dashboard of widgets): the same header over an unboxed body, so boxes never nest in boxes. Home spaces all sections with one gap and ends with one footer action row (`SectionFooterRow`). A repo guard (`scripts/home-section-frame.test.ts`) fails a Home section that renders a raw heading or hand-builds a bordered `bg-card` box, and fails when a registered section is not listed in it. Declare the section's main content read in `reads` (see [Declaring what a contribution reads](#declaring-what-a-contribution-reads)): Home then leaves the section out for anyone who may not read it (an anonymous visitor is checked against the anonymous role's rules), so a guest never sees "No open problems" for a read they were refused. A FAILED read is different: the section shows and says the data could not be loaded. With no section installed, `/` renders the `DashboardSlot` sections stacked by priority.

Home's page title (its one `h1`) always comes first, above the `HomeTopSlot` cards. A section that renders the page title declares `pageTitle: true` and renders the cards as the first child under its header; the shell then renders neither itself. Triage's two sections do this: the queue (title "Home") and, for a caller the queue is hidden from, the open problems. A title section is always in the top band. When no visible section declares `pageTitle`, the shell renders a "Home" title with the cards under it.

A title section is code-split, so Home must not move when its chunk arrives. Declare `fallback` (an eager component) in its metadata: Home renders it in the section's place while the chunk loads, and keeps the lower band back until the top band's chunks are in, so an eager lower section never renders first and gets pushed down. Make the fallback the section's own loading frame (header, facts line, verdict and queue skeletons at their final size) and render the same frame from the loaded page while its data is pending; triage does this with `HomeTriageSkeleton`.

```tsx
ext.slot(HomeSectionSlot, {
  id: "home-section",
  metadata: { id: "triage", order: 0, pageTitle: true },
  load: () => import("./pages/HomeTriagePage").then((m) => ({ default: m.HomeTriagePage })),
});

// HomeTriagePage
<PageLayout title="Home" maxWidth="5xl">
  <ExtensionSlot slot={HomeTopSlot} />
  {/* the queue */}
</PageLayout>;
```

To add rows, chips or actions to the triage list itself, use the triage slots and the backend issue sources described in [Triage](/checkstack/developer-guide/backend/triage/).

#### Plugin-Defined Slots

Plugins can expose their own slots using the `createSlot` utility from `@checkstack/frontend-api`. This allows other plugins to extend specific areas of your plugin's UI.

**Example: Catalog plugin exposing slots (from `@checkstack/catalog-common`)**

```typescript
import { createSlot } from "@checkstack/frontend-api";
import type { StatusKind } from "@checkstack/common";
import type { System } from "./types";

// Both slots are mounted per row, so the real definitions also pass a
// `contextKey` (see "Keeping slot context stable" below); it is left out here.

// Slot for state badges next to a system's name
export const SystemStateBadgesSlot = createSlot<{
  system: System;
  /** The system's one resolved status, when the surface has it (the Systems list). */
  resolvedStatus?: StatusKind;
}>("plugin.catalog.system-state-badges");

// Slot for adding actions to the system configuration page
export const CatalogSystemActionsSlot = createSlot<{
  systemId: string;
  systemName: string;
  // Every system id currently visible in this row's list. A filler that shows
  // per-system data can bulk-fetch for the whole visible set in ONE deduped
  // request keyed on this array, instead of one request per row (an N+1). Every
  // row receives the same ids, so identical-input queries collapse to one call.
  visibleSystemIds: string[];
}>("plugin.catalog.system-actions");
```

> [!TIP]
> Use `visibleSystemIds` for any per-system data a per-row action needs (for
> example the health-check count badge). Fetch a bulk endpoint keyed on the whole
> array from each row; because every row passes the same ids, the queries dedupe
> to a single request rather than fanning out one request per system.

##### Triage Home table slots

Home's "Needs attention" table is extended from `@checkstack/triage-common`, so a plugin adds to it without triage importing the plugin:

| Slot | Id | Context | Renders |
| --- | --- | --- | --- |
| `TriageSummarySlot` | `triage.home.summary` | `TriageSummaryContext`: `{ scope, environmentId }` | Extra items in the summary strip, after the Critical / Degraded / Watch / Healthy counts. |
| `TriageGroupActionsSlot` | `triage.home.groupActions` | `TriageGroupContext`: `{ group }` | Extra buttons in an EXPANDED row, next to Acknowledge and Snooze. |
| `TriageGroupDetailSlot` | `triage.home.groupDetail` | `TriageGroupContext`: `{ group }` | Extra content at the bottom of an EXPANDED row. |

```typescript
import { extensionScope } from "@checkstack/frontend-api";
import {
  TriageGroupDetailSlot,
  type TriageGroupContext,
} from "@checkstack/triage-common";

const ext = extensionScope(pluginMetadata);

const Runbook = ({ group }: TriageGroupContext) =>
  group.systemHref ? (
    <p className="px-3.5 py-2 text-sm">Runbook for {group.systemName}</p>
  ) : null;

ext.slot(TriageGroupDetailSlot, {
  id: "home-row",
  component: Runbook,
});
```

The row slots mount only for expanded rows and get one memoized context per group, so a filler re-renders only when its group changes. Keep them lean: gate actions on your own contract (`useGatedMutation`) and never fetch per row. To add problems to the table, contribute a backend issue source (`triageIssuesExtensionPoint`, see [Triage](/checkstack/developer-guide/backend/triage/)) instead of a slot.

##### `CatalogBrowseHealthSlot` (bulk health rollup)

The catalog browse view surfaces a group-level health rollup without depending on any health provider. It does this through the optional `CatalogBrowseHealthSlot` contract: catalog only **consumes** the slot, and a health provider plugin **fills** it.

The slot context passes the visible system ids and a callback the filler reports statuses to:

```typescript
export type CatalogHealthStatus = "healthy" | "degraded" | "unhealthy";
export type CatalogHealthStatuses = Record<string, CatalogHealthStatus>;

export interface CatalogBrowseHealthSlotContext {
  systemIds: string[];
  onStatuses: (statuses: CatalogHealthStatuses) => void;
  /** Optional: report whether the bulk fetch is still loading. */
  onLoading?: (loading: boolean) => void;
}

export const CatalogBrowseHealthSlot =
  createSlot<CatalogBrowseHealthSlotContext>("plugin.catalog.browse-health");
```

Contract rules:

- The filler renders nothing visible. It is a headless data boundary that bulk-fetches health for `systemIds` and reports the resolved statuses via `onStatuses`.
- `CatalogHealthStatus` is catalog's own vocabulary. A filler maps its own status enum into these three values so catalog stays decoupled from the provider's types.
- A system **absent** from the reported map is treated as `"unknown"` by the catalog rollup, never as healthy. This matters because healthy systems emit no per-system badge, so "all healthy" can only be derived from the reported data, not from rendered output.
- When the slot is unfilled (no health provider installed), group headers show member counts only and the health filter is disabled. Catalog remains fully functional.

Per-system badges continue to come from `SystemStateBadgesSlot`; this slot exists only to feed the group-level rollup and the health filter from the underlying status data.

Example filler (the health-provider side owns all cross-plugin coupling):

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { CatalogBrowseHealthSlot } from "@checkstack/catalog-common";

const ext = extensionScope(pluginMetadata);

ext.slot(CatalogBrowseHealthSlot, {
  id: "catalog.browse-health",
  load: () =>
    import("./CatalogBrowseHealthFiller").then((m) => ({
      default: m.CatalogBrowseHealthFiller,
    })),
});
```

##### `CatalogBrowseDataBoundarySlot` (bulk data for per-row contributions)

The catalog browse view AND the catalog management systems table mount small
contributions on every system row - state badges (`SystemStateBadgesSlot`), a
notification bell, and so on. Rendered naively, each one fetches its own data, so
a catalog with N systems issues O(N) requests on open (an N+1). This slot removes
that without coupling catalog to any provider: catalog only **renders** the
boundary (around the browse tree and around the manage systems table), and a
provider plugin **fills** it with a component that wraps the tree in a bulk-data
provider. The manage table surfaces no group rows, so it passes an empty
`groupIds`; a filler's group-badge provider then fetches nothing there.

```typescript
export interface CatalogBrowseDataBoundarySlotContext {
  systemIds: string[]; // every system id currently rendered in the browse view
  groupIds: string[]; // every real group id rendered (excludes the ungrouped section)
}

export const CatalogBrowseDataBoundarySlot =
  createSlot<CatalogBrowseDataBoundarySlotContext>(
    "plugin.catalog.browse-data-boundary",
  );
```

Contract rules:

- A filler is an **eager** component that receives the context plus React
  `children` (type `children` as optional so the component stays assignable to
  the slot context, which does not declare it) and MUST render `children`
  **exactly once** inside its provider. The per-row contributions inside then
  read bulk data from that provider's React context and issue no per-row request.
- catalog-frontend folds **every** registered filler around the tree, so multiple
  providers nest and the tree still renders exactly once. Nesting order between
  fillers is irrelevant (each provides its own context).
- When no filler is installed, the boundary renders the tree unchanged and each
  contribution falls back to its own fetch - catalog stays fully functional.
- Keep the filler a pure data provider (no visible output of its own).

Example filler: healthcheck-frontend wraps its own bulk health provider ([`CatalogBrowseHealthBadgeDataFiller.tsx`](https://github.com/enyineer/checkstack/blob/main/core/healthcheck-frontend/src/components/CatalogBrowseHealthBadgeDataFiller.tsx)). The incident, maintenance, SLO, anomaly and dependency frontends fill the same slot, each with the data it owns; no domain frontend imports another's provider.

```tsx
import { extensionScope, useGlobalScopeOptional } from "@checkstack/frontend-api";
import { CatalogBrowseDataBoundarySlot } from "@checkstack/catalog-common";
import { SystemHealthBadgeDataProvider } from "./components/SystemHealthBadgeData";

const CatalogBrowseHealthBadgeDataFiller = ({
  systemIds,
  children,
}: {
  systemIds: string[];
  groupIds: string[];
  children?: React.ReactNode;
}) => {
  // The browse view is scoped to the selected environment.
  const environmentId = useGlobalScopeOptional()?.environmentId ?? null;
  return (
    <SystemHealthBadgeDataProvider systemIds={systemIds} environmentId={environmentId}>
      {children}
    </SystemHealthBadgeDataProvider>
  );
};

const ext = extensionScope(pluginMetadata);

ext.slot(CatalogBrowseDataBoundarySlot, {
  id: "catalog.browse-health-badge-data",
  component: CatalogBrowseHealthBadgeDataFiller, // eager, NOT lazy `load`
});
```

##### `OptionsResolverSlot` and `FieldRendererSlot` (form fields)

The shared form (`SchemaForm` / `DynamicForm`) renders every config schema generically, and two slots from `@checkstack/frontend-api` let the plugin that owns a field supply what the form cannot know:

- `OptionsResolverSlot`: the options of a `field.options(ref)` field, keyed by the typed `defineOptionsResolver` ref. The resolver gets the form's values, the page's host values (`FormHostProvider`, e.g. the health-check strategy config) and the `rpcApi`.
- `FieldRendererSlot`: the component of a `field.custom(kind)` field, typed by the kind and ranked.

```typescript
import {
  OptionsResolverSlot,
  defineOptionsResolverExtension,
  extensionScope,
} from "@checkstack/frontend-api";
import {
  LOGSTREAM_PATTERN_OPTIONS_RESOLVER,
  LogstreamApi,
} from "@checkstack/logstream-common";

const ext = extensionScope(pluginMetadata);

ext.metadata(OptionsResolverSlot, {
  id: "options.logstream.patterns",
  metadata: defineOptionsResolverExtension({
    resolver: LOGSTREAM_PATTERN_OPTIONS_RESOLVER,
    resolve: async ({ hostValues, rpcApi }) => {
      const streamId = hostValues.streamId;
      if (typeof streamId !== "string") return [];
      const patterns = await rpcApi.forPlugin(LogstreamApi).listPatterns({ streamId, limit: 200 });
      return patterns.map((p) => ({ value: p.id, label: p.template }));
    },
  }),
});
```

The real contribution lives in [`core/logstream-frontend/src/health-options-resolvers.ts`](https://github.com/enyineer/checkstack/blob/main/core/logstream-frontend/src/health-options-resolvers.ts). Full guide: [Forms and fields](/checkstack/developer-guide/frontend/forms-and-fields/).

##### `HealthCheckEditorSectionSlot` and `AssignmentSettingsSectionSlot` (health check editor)

The health check editor is one page with ONE Save. A plugin adds its own settings to it through two typed slots from `@checkstack/healthcheck-common` (the slots live in the common package so peer domain plugins never import `@checkstack/healthcheck-frontend`):

- `HealthCheckEditorSectionSlot`: a section in the editor's **More** area, for check-level settings (context `{ configurationId?, strategyId, readOnly, registerPart }`; `configurationId` is `undefined` while the check is being created).
- `AssignmentSettingsSectionSlot`: a section in the per-system settings sheet (context `{ configurationId, systemId, readOnly, registerPart }`).

A filler renders its own titled section and never its own Save button. While it holds unsaved changes it registers an `EditorSavePart` with `registerPart`; the page's Save writes the check first, then calls every registered part's `save({ configurationId })` (in create mode that is the new check's id) and lists each part's result. A `save` that throws keeps the part staged and the page offers Retry. `useEditorPartRegistration` registers while `dirty` is true and unregisters when the section is clean or unmounts:

```tsx
import {
  HealthCheckEditorSectionSlot,
  useEditorPartRegistration,
  type HealthCheckEditorSectionContext,
} from "@checkstack/healthcheck-common";

function MyDefaultsSection({ configurationId, readOnly, registerPart }: HealthCheckEditorSectionContext) {
  const editor = useEditorForm({ /* load the plugin's settings for configurationId */ });
  const save = client.updateMySettings.useMutation();
  useEditorPartRegistration({
    registerPart,
    id: "my-plugin.defaults",
    label: "My defaults",
    dirty: editor.dirty && !readOnly,
    save: async ({ configurationId: savedId }) => {
      await save.mutateAsync({ configurationId: savedId, config: editor.form });
      editor.markSaved();
    },
  });
  return <section className="rounded-lg border bg-card p-4">{/* title + form */}</section>;
}

ext.slot(HealthCheckEditorSectionSlot, {
  id: "editor.my-defaults",
  load: () => import("./MyDefaultsSection").then((m) => ({ default: m.MyDefaultsSection })),
});
```

The anomaly plugin's **Anomaly defaults** and per-system **Anomaly exceptions** are the reference fillers (`core/anomaly-frontend/src/components/AnomalyDefaultsSection.tsx`, `AnomalyExceptionsSection.tsx`).

##### `AboutSectionsSlot` (platform About page)

The **About Checkstack** page (`@checkstack/about-frontend`) is a general,
platform-owned surface, so it must not depend on any specific plugin. It exposes
`AboutSectionsSlot` (from `@checkstack/about-common`) for plugins to CONTRIBUTE
self-contained section cards; the About page only renders whatever is registered.
This inverts the dependency: the owning plugin imports `@checkstack/about-common`,
never the other way round.

```typescript
import { createSlot } from "@checkstack/frontend-api";

export const AboutSectionsSlot = createSlot<undefined, { priority?: number }>(
  "plugin.about.sections",
);
```

Contract rules:

- Each contribution is fully self-contained: it renders its own card and gates
  itself (returning `null` when the viewer lacks the relevant access rule), so
  it never fires a request the viewer is not permitted to make.
- Extensions declare an optional `priority` in their metadata; the page renders
  them sorted ascending (lower first), mirroring `DashboardSlot`. Unspecified
  priority defaults to 0.

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { AboutSectionsSlot } from "@checkstack/about-common";

const ext = extensionScope(pluginMetadata);

ext.slot(AboutSectionsSlot, {
  id: "about.section",
  metadata: { priority: 10 },
  load: () =>
    import("./MyAboutSection").then((m) => ({ default: m.MyAboutSection })),
});
```

#### Registering extensions to slots

`FrontendPlugin.extensions` accepts only extensions built by your plugin's
**extension scope** (or the `define*` helpers). A raw `{ id, slot, component }`
object does not compile. The scope infers the component's props from the slot,
requires `metadata` exactly when the slot declares it, and prefixes every `id`
with the plugin id, so you write `"user-menu.items"` and get
`"myplugin.user-menu.items"`.

```typescript
import {
  createFrontendPlugin,
  extensionScope,
  UserMenuItemsSlot,
} from "@checkstack/frontend-api";
import {
  SystemStateBadgesSlot,
  CatalogSystemActionsSlot,
} from "@checkstack/catalog-common";
import { pluginMetadata } from "@checkstack/myplugin-common";

const ext = extensionScope(pluginMetadata);

export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    ext.slot(UserMenuItemsSlot, {
      id: "user-menu.account-item",
      metadata: { priority: 50 },
      component: MyAccountMenuItem,
    }),
    // Type-safe: component props are inferred from SystemStateBadgesSlot
    ext.slot(SystemStateBadgesSlot, {
      id: "system-state-badge",
      component: MySystemBadge, // Must accept { system: System; resolvedStatus? }
    }),
    ext.slot(CatalogSystemActionsSlot, {
      id: "system-actions",
      component: MySystemAction, // Must accept { systemId; systemName; visibleSystemIds }
    }),
  ],
});
```

| Builder | Use it for |
| --- | --- |
| `ext.slot(slot, { id, component \| load, metadata? })` | Any slot. |
| `ext.metadata(slot, { id, metadata })` | A slot whose consumers only read metadata (system actions, automation option resolvers, subject kinds). No `component: () => null`. |
| `ext.headless({ id, component })` | A component the shell mounts once and that renders nothing (`ShellHeadlessSlot`). |
| `ext.dashboardWidget({ id, title, ..., load })` | A dashboard section / widget (`DashboardSlot`). |

`createSlotExtension`, `defineMetadataExtension`, `defineHeadless` and
`defineDashboardWidget` are the same builders with a full id and no scope. Use
them in a `*-common` package that exports an extension factory for other
plugins; plugin frontends use the scope.

> [!IMPORTANT]
> Extension ids can be persisted: a `DashboardSlot` id is the widget id saved in
> dashboard layouts. A scoped id must therefore equal the id it replaces. A
> plugin that contributes on behalf of another feature and already persists that
> feature's prefix uses `extensionScope({ pluginId, idPrefix })`.

**Using `SlotContext` for component typing:**
```typescript
import type { SlotContext } from "@checkstack/frontend-api";
import { CatalogSystemActionsSlot } from "@checkstack/catalog-common";

// Props inferred directly from the slot definition - no manual interface needed!
type Props = SlotContext<typeof CatalogSystemActionsSlot>;
// Equivalent to: { systemId: string; systemName: string; visibleSystemIds: string[] }

export const MySystemAction: React.FC<Props> = ({ systemId, systemName }) => {
  // Full type safety - no casting, no unknown!
  return <Button onClick={() => doSomething(systemId)}>Action for {systemName}</Button>;
};
```

> [!TIP]
> Using `SlotContext` and the extension scope ensures compile-time type checking. If the slot definition changes, TypeScript will immediately flag any component prop mismatches.

#### Declaring what a contribution reads

Every contribution declares the contract procedures it reads: its component,
its lazy `load` target and its metadata hooks, transitively (the components
and hooks they use). Every builder (`ext.slot`, `ext.metadata`,
`ext.headless`, `ext.dashboardWidget`, `createSlotExtension`,
`defineSystemTab`, `defineSystemTabSection`, `defineDashboardDataSource`, ...)
takes two lists:

- `reads`: the procedures the contribution cannot do without, typically its
  main content read. The host mounts the contribution only for a caller who
  may read ALL of them.
- `optionalReads`: procedures it also reads but renders without (a side
  panel, a badge, a "managed by" line that renders nothing when denied).
  Declared so the reads are visible; they never gate.

```typescript
import { extensionScope, HomeSectionSlot } from "@checkstack/frontend-api";
import { resourceManagedByReads } from "@checkstack/auth-frontend";
import { incidentContract } from "@checkstack/incident-common";

ext.slot(HomeSectionSlot, {
  id: "home.open-incidents",
  reads: [incidentContract.listIncidents],
  optionalReads: [...resourceManagedByReads],
  metadata: { id: "open-incidents", order: 40 },
  load: () => import("./OpenIncidentsSection").then((m) => ({ default: m.OpenIncidentsSection })),
});
```

Name procedures by their contract object (`fooContract.listX`) or
`FooApi.contract.listX`; a plugin client exposes the same object as
`client.listX.procedure`.

**How hosts filter.** Every host goes through `useSlotExtensions` (directly or
via `<ExtensionSlot>`), which drops an extension whose `reads` the caller may
not read. Each read becomes a gate (`readsGate` in `@checkstack/common`),
evaluated by the same `evaluateGate` the routes and the sidebar use:

| Procedure | Gate |
| --- | --- |
| No access rule, signed-in only | `{ signedIn: true }` |
| No access rule, public | `{ public: true }` |
| Global-only rule | `{ procedure }` (the global rule) |
| Team-scoped rule | `{ procedure }` OR `{ inAnyTeam: true }` |

A team-scoped read can only be decided exactly with the call input, which only
the contribution knows, so a team member is mounted and the contribution's own
`useGatedQuery` decides: it renders nothing for a `denied` read. A guest, or a
signed-in caller with neither the rule nor a team, is never mounted. While
the caller's facts load, a contribution is kept only once its gate already
passes (gates only add access, so a pass is final).

**Shared components export their reads.** A component from another package
that reads on its own exports a read list; spread it into `reads` or
`optionalReads` of every contribution that renders it:

| Export | Package | Component |
| --- | --- | --- |
| `resourceManagedByReads` | `@checkstack/auth-frontend` | `ResourceManagedBy` |
| `teamOwnershipPickerReads` | `@checkstack/auth-frontend` | `TeamOwnershipPicker` |
| `resourceNamesReads` | `@checkstack/auth-frontend` | `useResourceNames` / `ScopedResourcePicker` |
| `systemHealthBadgeDataReads` | `@checkstack/healthcheck-frontend` | `SystemHealthBadgeDataProvider` |
| `tipReads` | `@checkstack/tips-frontend` | `TipBanner` |

A new shared component that reads does the same: export
`export const fooReads = [FooApi.contract.getX] as const;` next to it.

**Data sources and system tabs.** A dashboard data source declares its reads as
`optionalReads` on `defineDashboardDataSource`: a source stays registered for
every caller (a stored panel must still resolve it) and a panel whose read is
denied renders "No access" from its gated read. `defineSystemTab` and
`defineSystemTabSection` add the `source` procedure to `reads` for you; pass
`reads` / `optionalReads` only for the body's other reads.

The [slot-reads guard](/checkstack/developer-guide/frontend/ui-guards/)
follows every registration to the code it renders and fails when it reads a
procedure that is in neither list.

#### Keeping slot context stable (per-row slots)

`ExtensionSlot` memoizes every filler: a filler re-renders only when its
extension or the slot context changes. The context object is usually built
inline (`context={{ systemId, systemName }}`), so `ExtensionSlot` compares the
context **values** shallowly (`Object.is` per key). Two rules keep that cheap:

- Primitives are free. Memoize every array, object and function you put in a
  context (`useMemo` for `visibleSystemIds`). A value rebuilt on every render
  defeats the bail-out for the whole slot.
- In development, `ExtensionSlot` logs a warning once per slot when a context
  value is a new object or array on consecutive renders but deeply equal to the
  last one. That is the signature of an inline `[...]` or `{...}`: memoize it.

A slot mounted **per row** of a list or table (every visible row hosts every
registered filler, so a wasted render costs rows x fillers) can go one step
further and declare a `contextKey`. The key names exactly the values a filler's
output depends on; the slot then compares only those entries, so a context that
carries a freshly fetched record object for the same row does not re-render the
row:

```typescript
export const SystemStateBadgesSlot = createSlot<
  { system: System; resolvedStatus?: StatusKind }
>("plugin.catalog.system-state-badges", {
  contextKey: ({ system, resolvedStatus }) => [
    system.id,
    system.name,
    String(system.updatedAt),
    resolvedStatus,
  ],
});
```

The key is an array of primitives and referentially stable values, compared
entry by entry. Everything a filler reads from the context must be reflected in
the key, otherwise that value goes stale. The built-in per-row slots
(`CatalogSystemActionsSlot`, `SystemStateBadgesSlot`, `NavItemDecoratorSlot`)
declare one; declare one on every new slot that is mounted per row.

#### Eager `component` vs lazy `load`

Every extension provides exactly one of `component` or `load`:

- `component` (eager) - bundled with the plugin and registered at load. Use for
  LIGHT, always-rendered contributions (top bar items, user-menu links, status
  badges) where code-splitting would only add a load flash.
- `load` (lazy) - a `() => import(...).then((m) => ({ default: m.X }))` thunk.
  The framework renders it through `React.lazy` inside a Suspense boundary and a
  per-plugin error boundary, so its chunk is fetched on demand and a failed load
  is contained to that one contribution. Use for HEAVY or page-scoped
  contributions (dashboards, editors, chart panels).

```typescript
ext.slot(SystemSettingsSectionsSlot, {
  id: "system-settings",
  metadata: { order: 50, title: "My settings" },
  // Heavy editor -> lazy; only loads when the system's Settings tab renders.
  load: () =>
    import("./components/MyEditor").then((m) => ({ default: m.MyEditor })),
});
```

If you read extensions yourself via `useSlotExtensions` (e.g. to build a tab
bar) instead of `<ExtensionSlot>`, render each one with the `<ExtensionComponent
extension={ext} context={...} />` helper so both eager and lazy contributions
are handled uniformly.

#### Typed Metadata on Extensions

Some slots need each extension to declare a static descriptor at registration
time - for example, the system page's Settings tab needs each section's title,
position and read rule before it mounts the section body. Pass a second type
argument to `createSlot` to express that contract. `SystemSettingsSectionsSlot`
in [`core/catalog-common/src/system-tabs.ts`](https://github.com/enyineer/checkstack/blob/main/core/catalog-common/src/system-tabs.ts):

```typescript
import { createSlot } from "@checkstack/frontend-api";
import type { AccessRule } from "@checkstack/common";

export interface SystemSettingsSectionContext {
  system: System;
  canManageSystem: boolean;
  isGitOpsLocked: boolean;
}

export const SystemSettingsSectionsSlot = createSlot<
  SystemSettingsSectionContext,
  { order: number; title: string; readGate?: Gate }
>("plugin.catalog.system-settings-sections");
```

Extensions for a slot whose metadata type is non-`undefined` must supply a
`metadata` field; the scope's `slot` builder type-checks it. catalog-frontend
contributes the "Assistant memory" section this way:

```typescript
ext.slot(SystemSettingsSectionsSlot, {
  id: "system-settings.ai-memories",
  metadata: { order: 50, title: "Assistant memory" },
  load: () =>
    loadSystemMemoryButton().then(({ default: SystemMemoryButton }) => ({
      default: ({ system }) => (
        <SystemMemoryButton systemId={system.id} systemName={system.name} />
      ),
    })),
});
```

Consumers read metadata via `useSlotExtensions`, which subscribes to plugin
register/unregister events:

```typescript
import { useSlotExtensions } from "@checkstack/frontend-api";

const sections = useSlotExtensions(SystemSettingsSectionsSlot);
// sections[i].metadata is typed as { order; title; readGate? }
```

`<ExtensionSlot slot={…} context={…} />` remains the right tool when the
consumer just needs to render every extension inline. Reach for
`useSlotExtensions` only when you need metadata, ordering, or per-extension
gating logic.

#### Example: User Menu Extension

The user menu slot (`UserMenuItemsSlot`) receives a `UserMenuItemsContext` with pre-fetched user data for synchronous rendering:

```typescript
interface UserMenuItemsContext {
  accessRules: string[]; // the caller's global access rule ids ("*" for admins)
  hasCredentialAccount: boolean; // whether the user signs in with a password
}
```

**Menu item** (the About entry, [`core/about-frontend/src/AboutMenuItem.tsx`](https://github.com/enyineer/checkstack/blob/main/core/about-frontend/src/AboutMenuItem.tsx)):

```tsx
import { useNavigate } from "react-router";
import { Info } from "lucide-react";
import { DropdownMenuItem } from "@checkstack/ui";
import { resolveRoute } from "@checkstack/common";
import { aboutRoutes } from "@checkstack/about-common";

export function AboutMenuItem() {
  const navigate = useNavigate();

  return (
    <DropdownMenuItem
      onClick={() => navigate(resolveRoute(aboutRoutes.routes.page))}
      icon={<Info className="h-4 w-4" />}
    >
      About Checkstack
    </DropdownMenuItem>
  );
}
```

To hide an entry from callers who cannot open its target, evaluate the target
route's own gate (`accessApi.useGateAccess(gate)`) and return `null`, so the menu
and the route cannot disagree (see [Access gating](/checkstack/developer-guide/frontend/access-gating/)).

**Registration:**
```typescript
import {
  createFrontendPlugin,
  extensionScope,
  UserMenuItemsSlot,
} from "@checkstack/frontend-api";

const ext = extensionScope(pluginMetadata);

export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    ext.slot(UserMenuItemsSlot, {
      id: "user-menu.link",
      metadata: { priority: 50 },
      component: AboutMenuItem,
    }),
  ],
});
```

**Ordering menu items**

Extensions render below the name and email header, ordered by their optional
`priority` (ascending, lower first). Extensions that omit it default to `0`
and keep their registration order, which depends on plugin load order - so
declare a `priority` whenever position matters. The core contributions leave
gaps for third-party plugins to slot between them:

| Priority | Contribution |
|---|---|
| `10` | Settings (`auth-frontend`) |
| `40` | Help: Open the tour and Documentation (`tips-frontend`) |
| `50` | About Checkstack (`about-frontend`) |
| `100` | Sign out (`auth-frontend`) |

To render a visual divider above your section, emit a `DropdownMenuSeparator`
as your component's first child.

> [!NOTE]
> The account menu is a single narrow column and holds only a few entries.
> Keep it that way: a page of your own belongs under Settings, not in this
> menu. The name and email in the menu header link to the profile.

#### Example: Dashboard Widget

A dashboard widget is a plain component registered with `ext.dashboardWidget` (see [Start-page sections are dashboard widgets](#start-page-sections-are-dashboard-widgets)). Give the card its own opaque background; `Card` from `@checkstack/ui` already has one:

```tsx
import { Card, CardContent, CardHeader, CardTitle } from "@checkstack/ui";

export const MyDashboardWidget = () => {
  return (
    <Card>
      <CardHeader>
        <CardTitle>My Widget</CardTitle>
      </CardHeader>
      <CardContent>
        <p>Widget content here</p>
      </CardContent>
    </Card>
  );
};
```

### System hub slots

The system page is built from slots defined in `@checkstack/catalog-common` (`system-tabs.ts`), so a plugin adds to it without catalog importing the plugin:

| Slot | Purpose |
| --- | --- |
| `SystemTabsSlot` | A tab on the system page. `owned` tabs declare one state query (use `defineSystemTab`); `container` tabs host `SystemTabSectionsSlot` sections. |
| `SystemTabSectionsSlot` | A section inside a container tab. |
| `SystemOverviewCardsSlot` | A card on the overview tab. |
| `SystemActionsSlot` | An action in the system header. |
| `SystemSettingsSectionsSlot` | A section on the settings tab. |
| `SystemRailSectionsSlot` | A section in the side rail. |

```ts
import { extensionScope } from "@checkstack/frontend-api";
import { SystemActionsSlot, defineSystemTab } from "@checkstack/catalog-common";

const ext = extensionScope(pluginMetadata);

// Declared before the tab: the empty state references the extension itself.
const addDataAction = ext.metadata(SystemActionsSlot, {
  id: "system-action.add-data",
  metadata: { placement: "menu", priority: 10, useAction: useAddDataAction },
});

defineSystemTab({
  scope: ext,
  extensionId: "system-tab",
  id: "my-data",
  label: "My data",
  order: 65,
  // ONE per-system query, named by procedure: the input and the data are typed
  // from the contract, and the tab's read access is DERIVED from that
  // procedure's access rule. Drives the badge and the empty state.
  source: {
    api: MyDataApi,
    procedure: "listMyData",
    input: ({ systemId }) => ({ systemId }),
    // `visible` defaults to `count > 0`; `loading` is the initial load.
    state: ({ data }) => ({ count: data?.items.length ?? 0 }),
  },
  // Optional: shown to managers while the tab is empty. `action` is the
  // SystemActionsSlot extension used as the call to action: a reference, so a
  // typo is a type error. Contribute the same value in `extensions`.
  configurable: true,
  emptyState: {
    title: "No data yet",
    description: "What this tab shows once there is something.",
    action: addDataAction,
  },
  load: () =>
    import("./MyDataTab").then((m) => ({ default: m.MyDataTab })),
});
```

`defineSystemTabSection` is the same for a section of a container tab (`tabId`, `order`, `title` instead of the tab fields). A read that is not one plain query (a paginated list) passes `source: { access, useData, state }` instead: `access` is the contract procedure the data comes from (the read gate is still derived from it) and `useData(input)` is a hook returning a `GatedRead` (for example `useAllPagesQuery`). The hub gates the tab with that derived rule, and the generated state hook never queries for an empty system id.

Both helpers add the source procedure to the extension's `reads` automatically, so the host never mounts a tab whose source the caller may not read; pass `reads` / `optionalReads` for the body's other reads. The tab state follows the source read (`systemTabStateOfRead`): a `denied` read hides the tab, a FAILED read keeps it visible with no count so its body can say the data could not be loaded (a hidden tab would read as "nothing here"), and only a `ready` read goes through `state`.

Tab ids match `/^[a-z][a-z0-9-]{1,31}$/` (`isValidSystemTabId`); order tabs with `orderSystemTabs` and hide unavailable ones with `isSystemTabVisible`. The data behind the overview comes from the [system hub](/checkstack/developer-guide/backend/system-hub/).

How the page (`SystemHubPage` in `catalog-frontend`) uses the slots:

- **Tab bar.** Each tab's generated state hook (and each section's) runs in its own probe component. A tab shows when it, or any of its sections, reports `visible: true`, or when the caller manages the system and the tab is `configurable`. Counts are summed; `problemCount` renders red. The bar stays on skeleton chips until every probe has settled (bounded by a short grace period), so tabs do not pop in one by one. An unknown or hidden tab in the URL redirects (replace) to Overview.
- **Empty configurable tabs.** A `configurable` tab that settled empty (its own state and every section) is, for a manager, replaced by a shared "add the first X" empty state when its metadata declares `emptyState`, so no tab renders blank. The call to action is borrowed from a `SystemActionsSlot` extension the tab references (`emptyState.action`), so its label, target and access gate come from the action's own `useProcedureAccess` check and cannot drift. With no visible action the text renders alone. A tab whose body already has a proper empty state (Incidents) omits `emptyState`. A tab link that carries a tab intent (`?action=...`) skips the empty state so the target tab can open its form directly; the Dependencies tab uses this for "Add dependency".
- **Deep links into a tab.** `?kind=<title>` scrolls to and focuses the section whose `title` matches (case-insensitive), e.g. `/systems/<id>/incidents?kind=maintenance` lands on the Maintenance section.
- **Automations tab.** `automation-frontend` contributes the Automations tab (`SystemTabIds.automations`): the automations that acted on the system, newest first, each with its latest runs linking to the run page. It is not `configurable`, so it only shows when there is something to see.
- **Banner and header.** The status banner reads `catalog.getSystemSituation` and, when the caller may read triage issues (the `triage.issues` rule or a team grant on the system), the triage group's status (so acknowledgement and the banner agree); the read is gated on `useProcedureAccess(triageContract.getIssues)`, so a team member with a grant on the system and no global rules gets the same status. Every `SystemActionsSlot` entry's `useAction` runs in a probe; the highest-`priority` visible, enabled `primary` action becomes the banner button, `menu` actions fill the header overflow menu grouped `respond`, `monitor`, `manage`, `danger`.
- **Overview.** `SystemOverviewCardsSlot` cards render in a grid (`full` / `half` width) and reveal together once every card reported `onLoadingChange(sourceId, false)`. The health check card draws one 96-tick `HeartbeatStrip` per check from ONE `healthcheck.getSystemCheckHeartbeats` read (hatched ticks from `maintenance.getMaintenanceWindowsForRange`); the SLO card shows one card per objective with a `SloScale` error-budget ruler. Rail rows (Depends on, Affected downstream, Recent changes) use `StatusRow` from `@checkstack/ui`: status glyph, truncating label, right-aligned mono meta from `statusMetaText`.
- **Outage banner.** A bordered box with a 3px status-coloured top rule and a two-column fact grid (Down for, Failing, Response, Reach) built by `buildOutageBanner`, then Acknowledge and the one filled primary action.
- **Settings.** `SystemSettingsSectionsSlot` sections render under their `title` after the built-in About, Contacts, Links, Groups, Ownership and access, and Notifications sections, gated by `readGate`.

Contributions in the tree, as a reference:

| Plugin | Contribution |
| --- | --- |
| `healthcheck-frontend` | Checks tab, Overview card, "Add health check" menu action |
| `slo-frontend` | SLOs tab, full-width Overview card (one card per objective), "Add SLO" |
| `incident-frontend` | Incidents tab, open-incidents card, "Open INC-n" and "Declare incident" (primary) and "Declare incident" (menu) |
| `maintenance-frontend` | Maintenance section of the Incidents tab, "Open maintenance" (primary), "Schedule maintenance" |
| `anomaly-frontend` | Anomalies tab |
| `catalog-frontend` | Signals container tab, "Assistant memory" settings section |
| `logstream` / `metricstream` / `tracestream-frontend` | Sections of the Signals tab |
| `dependency-frontend` | Dependencies tab (inline editor for managers), "Depends on" rail section |
| `dashboards-frontend` | Dashboards tab |

## Creating Custom Extension Points

> [!IMPORTANT]
> Every exported `createSlot(...)` / `createExtensionPoint(...)` const needs a JSDoc comment whose first sentence says what the point is for. The [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) is generated from it, and `bun run generate:extension-catalog` (and CI) fails with the file and line of any definition that has none. After adding or changing a definition, run `bun run generate:extension-catalog`, then `bun run generate:docs-index`, and commit the result.

### Backend Extension Point

The owning plugin defines the entry shape and the extension point, and hands each contributor a handle through `env.registerExtensionPoint(ref, factory)`. The factory receives the contributing plugin's metadata, so the owner qualifies ids itself and the contributor never passes its plugin id. This is how `notification-backend` offers `notificationStrategyExtensionPoint` ([`core/notification-backend/src/index.ts`](https://github.com/enyineer/checkstack/blob/main/core/notification-backend/src/index.ts)).

```typescript
// my-platform-backend: the OWNER
import type { PluginMetadata, RegistryDefinition } from "@checkstack/common";
import { createBackendPlugin, createExtensionPoint } from "@checkstack/backend-api";

// 1. The entry shape: extend the shared registry definition.
export interface ExporterDefinition<TConfig = unknown> extends RegistryDefinition<TConfig> {
  export(args: { config: TConfig; payload: unknown }): Promise<void>;
}

// 2. The handle a contributor receives (methods already bound to its plugin).
export interface ExporterExtensionPoint {
  register(definition: ExporterDefinition): void;
}

/** Register an exporter that ships reports to an external system. */
export const exporterExtensionPoint =
  createExtensionPoint<ExporterExtensionPoint>("my-platform.exporter");

// 3. A registry keyed by the qualified id `<pluginId>.<id>`.
function createExporterRegistry() {
  const entries = new Map<string, ExporterDefinition>();
  return {
    register: ({ definition, plugin }: { definition: ExporterDefinition; plugin: PluginMetadata }) => {
      entries.set(`${plugin.pluginId}.${definition.id}`, definition);
    },
    get: (qualifiedId: string) => entries.get(qualifiedId),
    list: () => [...entries.values()],
  };
}

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    const registry = createExporterRegistry();
    // 4. Offer the point from `register`: contributions made before this runs
    //    are buffered and replayed, so load order does not matter.
    env.registerExtensionPoint(exporterExtensionPoint, ({ plugin }) => ({
      register: (definition) => registry.register({ definition, plugin }),
    }));
  },
});
```

```typescript
// some-domain-backend: a CONTRIBUTOR, in its own init
env.registerInit({
  deps: {},
  init: async () => {
    env.getExtensionPoint(exporterExtensionPoint).register({
      id: "s3",
      label: "Amazon S3",
      config: new Versioned({ version: 1, schema: s3ConfigSchema }),
      async export({ config, payload }) {
        // ...
      },
    });
  },
});
```

When the entry is generic over its config (as `NotificationStrategy` is), give the handle a generic `register` and erase the type at the registry boundary with a typed `defineX` helper (as `defineNotificationStrategy` does), never with a cast. Use `createSingleOwnerExtensionPoint` instead when exactly one plugin may contribute (the active backend of a kind). A platform package defines the point and a domain plugin contributes to it, never the reverse; see [Dependency direction](/checkstack/developer-guide/architecture/dependency-direction/).

### Frontend Extension Point (Slot)

To expose a slot from your plugin that other plugins can extend:

```typescript
// 1. Define the slot in your plugin's -common package
// e.g., in @checkstack/myplugin-common/src/slots.ts
import { createSlot } from "@checkstack/frontend-api";

// Define with typed context that extensions will receive
export const MyPluginCustomSlot = createSlot<{ itemId: string }>(
  "myplugin.custom.slot"
);

// 2. Export from your common package index
export * from "./slots";

// 3. Use the slot in your plugin's frontend component
import { ExtensionSlot } from "@checkstack/frontend-api";
import { MyPluginCustomSlot } from "@checkstack/myplugin-common";

export const MyComponent = ({ itemId }: { itemId: string }) => {
  return (
    <div>
      {/* Your plugin's content */}
      <h1>My Component</h1>
      
      {/* Extension point for other plugins */}
      <ExtensionSlot
        slot={MyPluginCustomSlot}
        context={{ itemId }}
      />
    </div>
  );
};

// 4. Other plugins can now register extensions
// e.g., in @checkstack/other-plugin-frontend
import { MyPluginCustomSlot } from "@checkstack/myplugin-common";

const ext = extensionScope(pluginMetadata);

export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    ext.slot(MyPluginCustomSlot, {
      id: "myplugin-extension",
      component: ({ itemId }) => <MyExtension itemId={itemId} />,
    }),
  ],
});
```

## Best Practices

### 1. Use Descriptive IDs

```typescript
// ✅ Good
id: "http-health-check"
id: "slack-notification"

// ❌ Bad
id: "check1"
id: "notif"
```

### 2. Provide Clear Descriptions

```typescript
label: "HTTP",
description: "Checks if an HTTP endpoint is responding",
```

### 3. Use Zod Descriptions

```typescript
const config = z.object({
  url: z.string().url().max(2048).describe("The URL to check"),
  timeout: z.number().int().min(100).max(60_000).describe("Request timeout in milliseconds"),
});
```

These descriptions are used to generate UI forms automatically. Bound every string, number and array (`.max()`, `.min()`): registries such as the auth and notification strategy registries reject an undescribed or unbounded config field at boot.

### 4. Handle Errors Gracefully

Turn an unknown thrown value into a message with `extractErrorMessage` from `@checkstack/common`, never with an `instanceof Error` check. For example, an integration provider's optional `testConnection`:

```typescript
import { extractErrorMessage } from "@checkstack/common";

async testConnection(config) {
  try {
    await pingService(config);
    return { success: true };
  } catch (error) {
    return { success: false, message: extractErrorMessage(error) };
  }
}
```

A health-check strategy is the exception: its `createClient` throws on a transport failure (connection refused, timeout), and the executor records it. See [Collector plugin development](/checkstack/developer-guide/backend/healthchecks/collectors/) for what may and may not fail a run.

### 5. Test Strategies

Inject the transport so a test does not need the network:

```typescript
import { describe, expect, it } from "bun:test";
import { TcpHealthCheckStrategy } from "./strategy";

describe("TcpHealthCheckStrategy", () => {
  it("throws when the connection is refused", async () => {
    const strategy = new TcpHealthCheckStrategy(() => ({
      connect: () => Promise.reject(new Error("Connection refused")),
      read: () => Promise.resolve(undefined),
      close: () => {},
    }));

    await expect(
      strategy.createClient({ host: "localhost", port: 12345, timeout: 5000 }),
    ).rejects.toThrow("Connection refused");
  });
});
```

## Next Steps

- [Extension catalog](/checkstack/developer-guide/reference/extension-catalog/)
- [Backend Plugin Development](/checkstack/developer-guide/backend/plugins/)
- [Frontend Plugin Development](/checkstack/developer-guide/frontend/plugins/)
- [Versioned Configurations](/checkstack/developer-guide/backend/versioned-configs/)
- [Contributing Guide](/checkstack/developer-guide/getting-started/contributing/)
