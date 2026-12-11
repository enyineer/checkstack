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

A **contract** that defines what implementations must provide:

```typescript
interface ExtensionPoint<T> {
  id: string;
  T: T; // Phantom type for type safety
}
```

### Strategy

An **implementation** of an extension point:

```typescript
interface Strategy {
  id: string;
  displayName: string;
  // ... strategy-specific methods
}
```

## Backend Extension Points

### HealthCheckStrategy

Implements custom health check methods.

#### Interface

```typescript
interface HealthCheckStrategy<Config = unknown> {
  /** Unique identifier for this strategy */
  id: string;

  /** Human-readable name */
  displayName: string;

  /** Optional description */
  description?: string;

  /** Current version of the configuration schema */
  configVersion: number;

  /** Validation schema for the strategy-specific config */
  configSchema: z.ZodType<Config>;

  /** Optional migrations for backward compatibility */
  migrations?: MigrationChain<Config>;

  /** Execute the health check */
  execute(config: Config): Promise<HealthCheckResult>;
}

interface HealthCheckResult {
  status: "healthy" | "unhealthy" | "degraded";
  latency?: number; // ms
  message?: string;
  metadata?: Record<string, unknown>;
}
```

#### Example: HTTP Health Check

```typescript
import { z } from "zod";
import { HealthCheckStrategy } from "@checkstack/backend-api";

const httpCheckConfig = z.object({
  url: z.string().url().describe("URL to check"),
  method: z.enum(["GET", "POST", "HEAD"]).default("GET"),
  timeout: z.number().min(100).max(30000).default(5000),
  expectedStatus: z.number().min(100).max(599).default(200),
  headers: z.record(z.string()).optional(),
});

type HttpCheckConfig = z.infer<typeof httpCheckConfig>;

export const httpHealthCheckStrategy: HealthCheckStrategy<HttpCheckConfig> = {
  id: "http-check",
  displayName: "HTTP Health Check",
  description: "Check if an HTTP endpoint is responding",
  configVersion: 1,
  configSchema: httpCheckConfig,

  async execute(config: HttpCheckConfig): Promise<HealthCheckResult> {
    const startTime = Date.now();

    try {
      const response = await fetch(config.url, {
        method: config.method,
        headers: config.headers,
        signal: AbortSignal.timeout(config.timeout),
      });

      const latency = Date.now() - startTime;

      if (response.status === config.expectedStatus) {
        return {
          status: "healthy",
          latency,
          message: `HTTP ${response.status}`,
        };
      } else {
        return {
          status: "unhealthy",
          latency,
          message: `Expected ${config.expectedStatus}, got ${response.status}`,
        };
      }
    } catch (error) {
      return {
        status: "unhealthy",
        latency: Date.now() - startTime,
        message: error instanceof Error ? error.message : "Unknown error",
      };
    }
  },
};
```

#### Registering a Health Check Strategy

```typescript
import { healthCheckExtensionPoint } from "@checkstack/backend-api";

export default createBackendPlugin({
  metadata: pluginMetadata,
  register(env) {
    // Get the health check registry
    const registry = env.getExtensionPoint(healthCheckExtensionPoint);

    // Register the strategy
    registry.register(httpHealthCheckStrategy);
  },
});
```

### ExporterStrategy

Exports metrics and data in various formats.

#### Interface

```typescript
interface ExporterStrategy<Config = unknown> {
  id: string;
  displayName: string;
  description?: string;
  configVersion: number;
  configSchema: z.ZodType<Config>;
  migrations?: MigrationChain<Config>;

  /** Export type: endpoint or file */
  type: "endpoint" | "file";

  /** For endpoint exporters: register routes */
  registerRoutes?(router: Hono, config: Config): void;

  /** For file exporters: generate file */
  generateFile?(config: Config): Promise<{
    filename: string;
    content: string | Buffer;
    mimeType: string;
  }>;
}
```

#### Example: Prometheus Exporter

```typescript
const prometheusConfig = z.object({
  path: z.string().default("/metrics"),
  includeTimestamps: z.boolean().default(false),
});

type PrometheusConfig = z.infer<typeof prometheusConfig>;

export const prometheusExporter: ExporterStrategy<PrometheusConfig> = {
  id: "prometheus",
  displayName: "Prometheus Metrics",
  description: "Export metrics in Prometheus format",
  configVersion: 1,
  configSchema: prometheusConfig,
  type: "endpoint",

  registerRoutes(router, config) {
    router.get(config.path, async (c) => {
      const metrics = await collectMetrics();
      const output = formatPrometheus(metrics, config.includeTimestamps);
      return c.text(output, 200, {
        "Content-Type": "text/plain; version=0.0.4",
      });
    });
  },
};
```

#### Example: CSV Exporter

```typescript
const csvConfig = z.object({
  includeHeaders: z.boolean().default(true),
  delimiter: z.string().default(","),
});

type CsvConfig = z.infer<typeof csvConfig>;

export const csvExporter: ExporterStrategy<CsvConfig> = {
  id: "csv",
  displayName: "CSV Export",
  description: "Export data as CSV file",
  configVersion: 1,
  configSchema: csvConfig,
  type: "file",

  async generateFile(config) {
    const data = await fetchData();
    const csv = formatCsv(data, config);

    return {
      filename: `export-${Date.now()}.csv`,
      content: csv,
      mimeType: "text/csv",
    };
  },
};
```

### NotificationStrategy

Send notifications via different channels.

#### Interface

```typescript
interface NotificationStrategy<Config = unknown> {
  id: string;
  displayName: string;
  description?: string;
  configVersion: number;
  configSchema: z.ZodType<Config>;
  migrations?: MigrationChain<Config>;

  /** Send a notification */
  send(config: Config, notification: Notification): Promise<void>;
}

interface Notification {
  title: string;
  message: string;
  severity: "info" | "warning" | "error" | "critical";
  metadata?: Record<string, unknown>;
}
```

#### Example: Slack Notification

```typescript
const slackConfig = z.object({
  webhookUrl: z.string().url(),
  channel: z.string().optional(),
  username: z.string().default("Checkstack"),
  iconEmoji: z.string().default(":robot_face:"),
});

type SlackConfig = z.infer<typeof slackConfig>;

export const slackNotificationStrategy: NotificationStrategy<SlackConfig> = {
  id: "slack",
  displayName: "Slack",
  description: "Send notifications to Slack",
  configVersion: 1,
  configSchema: slackConfig,

  async send(config, notification) {
    const color = {
      info: "#36a64f",
      warning: "#ff9900",
      error: "#ff0000",
      critical: "#990000",
    }[notification.severity];

    await fetch(config.webhookUrl, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        channel: config.channel,
        username: config.username,
        icon_emoji: config.iconEmoji,
        attachments: [
          {
            color,
            title: notification.title,
            text: notification.message,
            fields: Object.entries(notification.metadata || {}).map(
              ([key, value]) => ({
                title: key,
                value: String(value),
                short: true,
              })
            ),
          },
        ],
      }),
    });
  },
};
```

#### Example: Email Notification

```typescript
const emailConfig = z.object({
  smtpHost: z.string(),
  smtpPort: z.number().default(587),
  username: z.string(),
  password: z.string(),
  from: z.string().email(),
  to: z.array(z.string().email()),
});

type EmailConfig = z.infer<typeof emailConfig>;

export const emailNotificationStrategy: NotificationStrategy<EmailConfig> = {
  id: "email",
  displayName: "Email",
  description: "Send notifications via email",
  configVersion: 1,
  configSchema: emailConfig,

  async send(config, notification) {
    const transporter = createTransport({
      host: config.smtpHost,
      port: config.smtpPort,
      auth: {
        user: config.username,
        pass: config.password,
      },
    });

    await transporter.sendMail({
      from: config.from,
      to: config.to.join(", "),
      subject: notification.title,
      text: notification.message,
      html: formatEmailHtml(notification),
    });
  },
};
```

### AuthenticationStrategy

Integrate authentication providers using Better Auth.

#### Interface

```typescript
interface AuthenticationStrategy<Config = unknown> {
  id: string;
  displayName: string;
  description?: string;
  configVersion: number;
  configSchema: z.ZodType<Config>;
  migrations?: MigrationChain<Config>;

  /** Configure Better Auth with this strategy */
  configure(config: Config): BetterAuthConfig;
}
```

#### Example: OAuth Provider

```typescript
const oauthConfig = z.object({
  clientId: z.string(),
  clientSecret: z.string(),
  authorizationUrl: z.string().url(),
  tokenUrl: z.string().url(),
  userInfoUrl: z.string().url(),
});

type OAuthConfig = z.infer<typeof oauthConfig>;

export const oauthStrategy: AuthenticationStrategy<OAuthConfig> = {
  id: "oauth",
  displayName: "OAuth 2.0",
  description: "Authenticate using OAuth 2.0",
  configVersion: 1,
  configSchema: oauthConfig,

  configure(config) {
    return {
      socialProviders: {
        custom: {
          clientId: config.clientId,
          clientSecret: config.clientSecret,
          authorizationUrl: config.authorizationUrl,
          tokenUrl: config.tokenUrl,
          userInfoUrl: config.userInfoUrl,
        },
      },
    };
  },
};
```

> [!WARNING] Registration Check Requirement
>
> If your custom authentication strategy creates new user accounts automatically (e.g., LDAP, SSO, or custom OAuth implementations), you **must** check the platform's registration settings before creating users.
>
> Use the typed RPC client to call `auth-backend.getRegistrationStatus()` and verify that `allowRegistration` is `true` before creating any new users. If registration is disabled, throw an appropriate error.
>
> **Example:**
> ```typescript
> import { coreServices } from "@checkstack/backend-api";
> import { AuthApi } from "@checkstack/auth-common";
>
> env.registerInit({
>   deps: {
>     rpcClient: coreServices.rpcClient,
>     logger: coreServices.logger,
>   },
>   init: async ({ rpcClient, logger }) => {
>     // In your user sync/creation logic:
>     try {
>       const authClient = rpcClient.forPlugin(AuthApi);
>       const { allowRegistration } = await authClient.getRegistrationStatus();
>       
>       if (!allowRegistration) {
>         throw new Error(
>           "Registration is disabled. Please contact an administrator."
>         );
>       }
>       
>       // Proceed with user creation
>     } catch (error) {
>       logger.warn("Failed to check registration status:", error);
>       throw error;
>     }
>   },
> });
> ```
>
> This ensures administrators have full control over user registration across all authentication methods. See [Backend Service Communication](/checkstack/developer-guide/backend/services/) for more details on using the RPC client.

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
[App shell](/checkstack/developer-guide/frontend/app-shell/#shell-slots). The
old `NavbarLeftSlot`, `NavbarCenterSlot` and `NavbarRightSlot` are gone: mount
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
  load: () => import("./QueueBacklogSection").then((m) => ({ default: m.QueueBacklogSection })),
})
```

A widget is sized to its content on view, so render nothing (return `null`) when there is nothing to show and it takes no space.

##### Home sections

Home (`/`) is a stack of **sections**, contributed through `HomeSectionSlot` (`@checkstack/frontend-api`). Home renders every section the visitor may see, ordered by `order`, under the `HomeTopSlot` cards. The triage plugin contributes what needs attention (`triage`, order 0) and the dashboards plugin the dashboards the user pinned (`pinned-dashboards`, order 100).

```typescript
import { extensionScope, HomeSectionSlot } from "@checkstack/frontend-api";

const ext = extensionScope(pluginMetadata);

ext.slot(HomeSectionSlot, {
  id: "home.on-call",
  // Lower `order` comes first; leave room between sections.
  // `accessRule` (optional) hides the section from visitors who lack it.
  metadata: { id: "on-call", order: 50, accessRule: myAccess.rota.read },
  load: () => import("./OnCallSection").then((m) => ({ default: m.OnCallSection })),
});
```

A section renders its own heading and returns `null` when it has nothing to show, so it takes no space. A section with an `accessRule` is left out for anyone who lacks it (an anonymous visitor is checked against the anonymous role's rules). With no section installed, `/` renders the `DashboardSlot` sections stacked by priority.

To add rows, chips or actions to the triage list itself, use the triage slots and the backend issue sources described in [Triage](/checkstack/developer-guide/backend/triage/).

> [!WARNING]
> `HomeViewSlot` and the Home view switch (`?view=`) were removed. Contribute a `HomeSectionSlot` section instead. `HomePageSlot` was removed earlier.

#### Plugin-Defined Slots

Plugins can expose their own slots using the `createSlot` utility from `@checkstack/frontend-api`. This allows other plugins to extend specific areas of your plugin's UI.

**Example: Catalog plugin exposing slots (from `@checkstack/catalog-common`)**

```typescript
import { createSlot } from "@checkstack/frontend-api";
import type { System } from "./types";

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
import { createSlotExtension } from "@checkstack/frontend-api";
import {
  TriageGroupDetailSlot,
  type TriageGroupContext,
} from "@checkstack/triage-common";

const Runbook = ({ group }: TriageGroupContext) =>
  group.systemHref ? (
    <p className="px-3.5 py-2 text-sm">Runbook for {group.systemName}</p>
  ) : null;

createSlotExtension(TriageGroupDetailSlot, {
  id: "runbooks.home-row",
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

Example filler (dashboard-frontend wraps its existing bulk badge-data provider):

```tsx
import { extensionScope } from "@checkstack/frontend-api";
import { CatalogBrowseDataBoundarySlot } from "@checkstack/catalog-common";
import { SystemBadgeDataProvider } from "@checkstack/dashboard-frontend";

const CatalogBrowseBadgeDataFiller = ({
  systemIds,
  children,
}: {
  systemIds: string[];
  groupIds: string[];
  children?: React.ReactNode;
}) => (
  <SystemBadgeDataProvider systemIds={systemIds}>
    {children}
  </SystemBadgeDataProvider>
);

const ext = extensionScope(pluginMetadata);

ext.slot(CatalogBrowseDataBoundarySlot, {
  id: "catalog.browse-boundary",
  component: CatalogBrowseBadgeDataFiller, // eager, NOT lazy `load`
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
import { LOGSTREAM_PATTERN_OPTIONS_RESOLVER } from "@checkstack/logstream-common";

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

Full guide: [Forms and fields](/checkstack/developer-guide/frontend/forms-and-fields/).

##### `HealthCheckEditorSectionSlot` and `AssignmentSettingsSectionSlot` (health check editor)

The health check editor is one page with ONE Save. A plugin adds its own settings to it through two typed slots from `@checkstack/healthcheck-frontend`:

- `HealthCheckEditorSectionSlot`: a section in the editor's **More** area, for check-level settings (context `{ configurationId?, strategyId, readOnly, registerPart }`; `configurationId` is `undefined` while the check is being created).
- `AssignmentSettingsSectionSlot`: a section in the per-system settings sheet (context `{ configurationId, systemId, readOnly, registerPart }`).

A filler renders its own titled section and never its own Save button. While it holds unsaved changes it registers an `EditorSavePart` with `registerPart`; the page's Save writes the check first, then calls every registered part's `save({ configurationId })` (in create mode that is the new check's id) and lists each part's result. A `save` that throws keeps the part staged and the page offers Retry. `useEditorPartRegistration` registers while `dirty` is true and unregisters when the section is clean or unmounts:

```tsx
import {
  HealthCheckEditorSectionSlot,
  useEditorPartRegistration,
  type HealthCheckEditorSectionContext,
} from "@checkstack/healthcheck-frontend";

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

> [!WARNING]
> BREAKING: the IDE slots `HealthCheckConfigIDENodeSlot`, `HealthCheckConfigIDEPanelSlot`, `AssignmentIDENodeSlot` and `AssignmentIDEPanelSlot` (with `HealthCheckConfigIDEContext` / `AssignmentIDEContext`) are removed together with the tree editor. Render one section through the slots above and save through `registerPart`.

##### `HealthCheckConfigOptionsResolverSlot` and `AutomationOptionsResolverSlot` (removed)

> [!WARNING]
> BREAKING: `HealthCheckConfigOptionsResolverSlot` (`@checkstack/healthcheck-frontend`) and `AutomationOptionsResolverSlot` (`@checkstack/automation-common`) are removed, together with the plain-string resolver constants (`CATALOG_SYSTEM_OPTIONS_RESOLVER`, `INCIDENT_OPTIONS_RESOLVER`, `*_STREAM_OPTIONS_RESOLVER`, ...). A field holding an entity id is now `field.resource({ type, action })`, rendered by the caller-scoped resource picker. Every other list is a `defineOptionsResolver` ref contributed once through `OptionsResolverSlot`; the health-check editor passes the strategy config as form host values instead of `strategyConfig`.

##### `SystemSignalsSlot` (removed)

> [!WARNING]
> BREAKING: `SystemSignalsSlot` (slot id `plugin.catalog.system-signals`) and its context type `SystemSignalsSlotContext` were removed from `@checkstack/catalog-common`. Nothing rendered the slot since Home and the dashboard System health widget moved to `triage.getIssues`, so fillers were already inert. Remove your `createSlotExtension(SystemSignalsSlot, ...)` registration and contribute a `TriageIssueSource` from your backend instead (see [triage](/checkstack/developer-guide/backend/triage/)). The `SystemSignal` / `SystemSignalsMap` value types stay: shared signal derivers still return them and backends convert them with `signalToDraft`.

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
time - for example, the Infrastructure Settings tab bar needs a label, icon,
and access rules to render its nav before the tab body is mounted. Pass a
second type argument to `createSlot` to express that contract:

```typescript
import { createSlot } from "@checkstack/frontend-api";
import type { AccessRule } from "@checkstack/common";

export interface InfrastructureTabContext {
  canUpdate: boolean;
}

export interface InfrastructureTabMetadata {
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  readAccess: AccessRule;
  manageAccess: AccessRule;
  order?: number;
}

export const InfrastructureTabsSlot = createSlot<
  InfrastructureTabContext,
  InfrastructureTabMetadata
>("infrastructure.tabs");
```

Extensions for a slot whose metadata type is non-`undefined` must supply a
`metadata` field; the scope's `slot` builder type-checks it:

```typescript
ext.slot(InfrastructureTabsSlot, {
  id: "infrastructure.tab",
  component: QueueInfrastructureTab,
  metadata: {
    label: "Queue",
    icon: Gauge,
    readAccess: queueAccess.settings.read,
    manageAccess: queueAccess.settings.manage,
    order: 10,
  },
});
```

Consumers read metadata via `useSlotExtensions`, which subscribes to plugin
register/unregister events:

```typescript
import { useSlotExtensions } from "@checkstack/frontend-api";

const tabs = useSlotExtensions(InfrastructureTabsSlot);
// tabs[i].metadata is typed as InfrastructureTabMetadata
```

`<ExtensionSlot slot={…} context={…} />` remains the right tool when the
consumer just needs to render every extension inline. Reach for
`useSlotExtensions` only when you need metadata, ordering, or per-extension
gating logic.

#### Example: User Menu Extension

The user menu slot (`UserMenuItemsSlot`) receives a `UserMenuItemsContext` with pre-fetched user data for synchronous rendering:

```typescript
interface UserMenuItemsContext {
  accessRules: string[];      // Pre-fetched user access rules
  hasCredentialAccount: boolean;  // Whether user has credential auth
}
```

**Access-gated menu item:**
```typescript
import type { UserMenuItemsContext } from "@checkstack/frontend-api";
import { resolveRoute } from "@checkstack/common";
import { access, myRoutes } from "@checkstack/myplugin-common";
import { DropdownMenuItem } from "@checkstack/ui";
import { Link } from "react-router";
import { Settings } from "lucide-react";

export const MyPluginMenuItems = ({
  accessRules: userPerms,
}: UserMenuItemsContext) => {
  const qualifiedId = access.myAccess.qualifiedId;
  const canAccess = userPerms.includes("*") || userPerms.includes(qualifiedId);

  if (!canAccess) return null;

  return (
    <Link to={resolveRoute(myRoutes.routes.settings)}>
      <DropdownMenuItem icon={<Settings className="h-4 w-4" />}>
        My Settings
      </DropdownMenuItem>
    </Link>
  );
};
```

**Registration:**
```typescript
import { extensionScope, UserMenuItemsSlot } from "@checkstack/frontend-api";

const ext = extensionScope(pluginMetadata);

export default createFrontendPlugin({
  metadata: pluginMetadata,
  extensions: [
    ext.slot(UserMenuItemsSlot, {
      id: "user-menu.items",
      metadata: { priority: 50 },
      component: MyPluginMenuItems,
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

```typescript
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

`defineSystemTabSection` is the same for a section of a container tab (`tabId`, `order`, `title` instead of the tab fields). A read that is not one plain query (a paginated list) passes `source: { access, useData, state }` instead: `access` is the contract procedure the data comes from (the read gate is still derived from it) and `useData(input)` is a hook returning `{ data, isLoading }`. The hub gates the tab with that derived rule, and the generated state hook never queries for an empty system id.

Tab ids match `/^[a-z][a-z0-9-]{1,31}$/` (`isValidSystemTabId`); order tabs with `orderSystemTabs` and hide unavailable ones with `isSystemTabVisible`. The data behind the overview comes from the [system hub](/checkstack/developer-guide/backend/system-hub/).

How the page (`SystemHubPage` in `catalog-frontend`) uses the slots:

- **Tab bar.** Each tab's generated state hook (and each section's) runs in its own probe component. A tab shows when it, or any of its sections, reports `visible: true`, or when the caller manages the system and the tab is `configurable`. Counts are summed; `problemCount` renders red. The bar stays on skeleton chips until every probe has settled (bounded by a short grace period), so tabs do not pop in one by one. An unknown or hidden tab in the URL redirects (replace) to Overview.
- **Empty configurable tabs.** A `configurable` tab that settled empty (its own state and every section) is, for a manager, replaced by a shared "add the first X" empty state when its metadata declares `emptyState`, so no tab renders blank. The call to action is borrowed from a `SystemActionsSlot` extension the tab references (`emptyState.action`), so its label, target and access gate come from the action's own `useProcedureAccess` check and cannot drift. With no visible action the text renders alone. A tab whose body already has a proper empty state (Incidents) omits `emptyState`. A tab link that carries a tab intent (`?action=...`) skips the empty state so the target tab can open its form directly; the Dependencies tab uses this for "Add dependency".
- **Deep links into a tab.** `?kind=<title>` scrolls to and focuses the section whose `title` matches (case-insensitive), e.g. `/systems/<id>/incidents?kind=maintenance` lands on the Maintenance section.
- **Automations tab.** `automation-frontend` contributes the Automations tab (`SystemTabIds.automations`): the automations that acted on the system, newest first, each with its latest runs linking to the run page. It is not `configurable`, so it only shows when there is something to see.
- **Banner and header.** The status banner reads `catalog.getSystemSituation` and, when the caller may read triage issues (the `triage.issues` rule or a team grant on the system), the triage group's status (so acknowledgement and the banner agree); the read is gated on `useProcedureAccess(triageContract.getIssues)`, so a team member with a grant on the system and no global rules gets the same status. Every `SystemActionsSlot` entry's `useAction` runs in a probe; the highest-`priority` visible, enabled `primary` action becomes the banner button, `menu` actions fill the header overflow menu grouped `respond`, `monitor`, `manage`, `danger`.
- **Overview.** `SystemOverviewCardsSlot` cards render in a grid (`full` / `half` width) and reveal together once every card reported `onLoadingChange(sourceId, false)`. The health check card draws one 96-tick `HeartbeatStrip` per check from ONE `healthcheck.getSystemCheckHeartbeats` read (hatched ticks from `maintenance.getMaintenanceWindowsForRange`); the SLO card shows one card per objective with a `SloScale` error-budget ruler. Rail rows (Depends on, Affected downstream, Recent changes) use `StatusRow` from `@checkstack/ui`: status glyph, truncating label, right-aligned mono meta from `statusMetaText`.
- **Outage banner.** A bordered box with a 3px status-coloured top rule and a two-column fact grid (Down for, Failing, Response, Reach) built by `buildOutageBanner`, then Acknowledge and the one filled primary action.
- **Settings.** `SystemSettingsSectionsSlot` sections render under their `title` after the built-in About, Contacts, Links, Groups, Ownership and access, and Notifications sections, gated by `readAccess`.

> [!WARNING]
> The pre-hub slots `SystemDetailsSlot`, `SystemDetailsTopSlot`, `SystemEditorSlot` and `SystemMetaSlot` were removed. Move a full panel to `SystemTabsSlot` (or a section of a container tab via `SystemTabSectionsSlot`), a summary to `SystemOverviewCardsSlot`, an editor or read-only fact to `SystemSettingsSectionsSlot`, and a prominent alert to the situation banner (contribute to `catalog.getSystemSituation` from your backend, see the [system hub](/checkstack/developer-guide/backend/system-hub/)).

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

```typescript
// 1. Define the interface
export interface CustomStrategy<Config = unknown> {
  id: string;
  displayName: string;
  configSchema: z.ZodType<Config>;
  execute(config: Config): Promise<Result>;
}

// 2. Create the extension point
import { createExtensionPoint } from "@checkstack/backend-api";

export const customExtensionPoint = createExtensionPoint<CustomStrategy[]>(
  "custom-extension"
);

// 3. Create a registry
export class CustomRegistry {
  private strategies = new Map<string, CustomStrategy>();

  register(strategy: CustomStrategy) {
    this.strategies.set(strategy.id, strategy);
  }

  getStrategy(id: string): CustomStrategy | undefined {
    return this.strategies.get(id);
  }

  getStrategies(): CustomStrategy[] {
    return Array.from(this.strategies.values());
  }
}

// 4. Register in core
const registry = new CustomRegistry();
env.registerExtensionPoint(customExtensionPoint, registry);

// 5. Plugins can now register implementations
const myStrategy: CustomStrategy = {
  id: "my-impl",
  displayName: "My Implementation",
  configSchema: z.object({ /* ... */ }),
  async execute(config) {
    // Implementation
  },
};

const registry = env.getExtensionPoint(customExtensionPoint);
registry.register(myStrategy);
```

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
displayName: "HTTP Health Check",
description: "Checks if an HTTP endpoint is responding with the expected status code"
```

### 3. Use Zod Descriptions

```typescript
const config = z.object({
  url: z.string().url().describe("The URL to check"),
  timeout: z.number().describe("Request timeout in milliseconds"),
});
```

These descriptions are used to generate UI forms automatically.

### 4. Handle Errors Gracefully

```typescript
async execute(config) {
  try {
    // Implementation
  } catch (error) {
    return {
      status: "unhealthy",
      message: error instanceof Error ? error.message : "Unknown error",
    };
  }
}
```

### 5. Test Strategies

```typescript
import { describe, expect, test } from "bun:test";

describe("HTTP Health Check Strategy", () => {
  test("returns healthy for 200 response", async () => {
    const result = await httpHealthCheckStrategy.execute({
      url: "https://example.com",
      method: "GET",
      timeout: 5000,
      expectedStatus: 200,
    });

    expect(result.status).toBe("healthy");
  });
});
```

## Next Steps

- [Extension catalog](/checkstack/developer-guide/reference/extension-catalog/)
- [Backend Plugin Development](/checkstack/developer-guide/backend/plugins/)
- [Frontend Plugin Development](/checkstack/developer-guide/frontend/plugins/)
- [Versioned Configurations](/checkstack/developer-guide/backend/versioned-configs/)
- [Contributing Guide](/checkstack/developer-guide/getting-started/contributing/)
