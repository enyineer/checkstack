import { z } from "zod";
import { pluginIdSchema } from "@checkstack/common";

/**
 * The plugin FAMILIES the scaffolder can start from.
 *
 * A family is a kind of plugin that contributes to ONE extension point of a
 * platform host plugin (a health-check strategy, a notification channel, a
 * storage adapter, ...). `bun run create --family <id>` and
 * `create-checkstack-plugin --family <id>` render a minimal but complete,
 * working example of that family: a config schema, a real implementation stub,
 * the registration through the real extension point and a test.
 *
 * This registry is the single source of truth: the scaffold engine, both CLIs
 * (flags, help text, prompt), the generated `package.json` dependencies, the
 * docs table and the guards read it. Nothing else lists the families.
 *
 * A family never depends on a host's `*-backend` implementation (see
 * `.claude/rules/dependencies.md`): its dependencies are the host's
 * `*-backend-api` contract and `*-common` package. The one exception is the
 * integration provider, whose contract is still owned by `integration-backend`
 * (`integrationProviderExtensionPoint`), which is recorded here.
 */

/** The package types a family can emit (the same names as the plain scaffold). */
export const FAMILY_PACKAGE_TYPES = ["common", "backend", "frontend"] as const;
export type FamilyPackageType = (typeof FAMILY_PACKAGE_TYPES)[number];

export const FAMILY_IDS = [
  "healthcheck-strategy",
  "notification-channel",
  "auth-strategy",
  "integration-provider",
  "automation-action",
  "storage-backend",
  "cache-backend",
  "queue-backend",
  "secrets-backend",
  "speech-engine",
  "status-widget",
  "dashboard-widget",
  "flow-node-type",
] as const;

export const familyIdSchema = z.enum(FAMILY_IDS);
export type FamilyId = z.infer<typeof familyIdSchema>;

/** The dependencies one package of a family declares, besides the common ones. */
export interface FamilyPackageDependencies {
  /** Public `@checkstack/*` packages the package imports (the host's contract and common). */
  host: readonly string[];
  /** Third-party packages with their ranges (`zod` is always added from the host table). */
  external?: Readonly<Record<string, string>>;
}

export interface PluginFamily {
  /** The value of `--family`. */
  id: FamilyId;
  /** Short name shown in prompts and docs (sentence case). */
  label: string;
  /** One sentence: what a plugin of this family adds. */
  description: string;
  /**
   * The package types it emits, in dependency order. Backend-only families emit
   * `["backend"]`; a family with a UI (a widget) emits the common/backend/frontend trio.
   */
  packageTypes: readonly FamilyPackageType[];
  /**
   * The prefix of the plugin id and package name (`healthcheck-` makes
   * `healthcheck-acme` and `@scope/healthcheck-acme-backend`). A name that
   * already starts with it is kept as is.
   */
  namePrefix: string;
  /** The extension point the plugin contributes to. */
  extensionPoint: {
    /** The exported const (`notificationStrategyExtensionPoint`). */
    export: string;
    /** The host package that exports it. */
    package: string;
    /** The extension point id the host registers it under. */
    id: string;
  };
  /** The first-party plugin the template is modeled on. */
  modeledOn: string;
  /** What the rendered plugin contributes, in one line (the example's own behaviour). */
  example: string;
  /**
   * Where the contribution shows up in the dev server: the page of its host
   * and how to find it there (`{{name}}` is the plugin's display name). Printed
   * after scaffolding and in the README; the scaffold matrix
   * (`create-checkstack-plugin`) follows every one of them in a browser.
   */
  seeIt: { path: string; where: string };
  /** What each emitted package depends on besides `@checkstack/backend-api` and `@checkstack/common`. */
  dependencies: Readonly<
    Partial<Record<FamilyPackageType, FamilyPackageDependencies>>
  >;
}

export const PLUGIN_FAMILIES: readonly PluginFamily[] = [
  {
    id: "healthcheck-strategy",
    label: "Health-check strategy",
    description:
      "A new kind of health check: its config, transport probe and result metrics.",
    packageTypes: ["backend"],
    namePrefix: "healthcheck-",
    extensionPoint: {
      export: "healthCheckStrategyExtensionPoint",
      package: "@checkstack/healthcheck-backend-api",
      id: "healthcheck.strategy",
    },
    modeledOn: "plugins/healthcheck-tcp-backend",
    example: "A strategy that checks that a URL answers a request.",
    seeIt: {
      path: "/health-checks/new",
      where: 'choose More types; it is in the list as "{{name}} URL"',
    },
    dependencies: {
      backend: {
        host: [
          "@checkstack/healthcheck-backend-api",
          "@checkstack/healthcheck-common",
        ],
      },
    },
  },
  {
    id: "notification-channel",
    label: "Notification channel",
    description:
      "A delivery channel for notifications (chat, push, e-mail, a webhook).",
    packageTypes: ["backend"],
    namePrefix: "notification-",
    extensionPoint: {
      export: "notificationStrategyExtensionPoint",
      package: "@checkstack/notification-backend-api",
      id: "notification.strategy",
    },
    modeledOn: "plugins/notification-gotify-backend",
    example: "A channel that posts each notification as JSON to a URL.",
    seeIt: {
      path: "/settings/notification-routing",
      where: "it is in the list of delivery channels",
    },
    dependencies: {
      backend: { host: ["@checkstack/notification-backend-api"] },
    },
  },
  {
    id: "auth-strategy",
    label: "Authentication strategy",
    description: "A way to sign in: an OAuth 2.0 / OpenID Connect provider.",
    packageTypes: ["backend"],
    namePrefix: "auth-",
    extensionPoint: {
      export: "authStrategyExtensionPoint",
      package: "@checkstack/auth-backend-api",
      id: "auth.strategy",
    },
    modeledOn: "plugins/auth-github-backend",
    example: "A generic OpenID Connect sign-in driven by a discovery URL.",
    seeIt: {
      path: "/settings/sign-in",
      where: "it is in the list of sign-in methods, switched off",
    },
    dependencies: {
      backend: { host: ["@checkstack/auth-backend-api"] },
    },
  },
  {
    id: "integration-provider",
    label: "Integration provider",
    description:
      "A connection to an external service (a ticketing or chat system) other plugins use.",
    packageTypes: ["backend"],
    namePrefix: "integration-",
    extensionPoint: {
      export: "integrationProviderExtensionPoint",
      package: "@checkstack/integration-backend",
      id: "integration.provider",
    },
    modeledOn: "plugins/integration-jira-backend",
    example:
      "A provider with a base URL and token that tests its connection by calling a URL.",
    seeIt: {
      path: "/settings/integrations",
      where: "it is in the list of providers",
    },
    dependencies: {
      backend: {
        host: ["@checkstack/integration-backend"],
      },
    },
  },
  {
    id: "automation-action",
    label: "Automation action",
    description:
      "A step the automation editor offers: callable work with a config and a result.",
    packageTypes: ["backend"],
    namePrefix: "automation-",
    extensionPoint: {
      export: "automationActionExtensionPoint",
      package: "@checkstack/automation-backend-api",
      id: "automation.action",
    },
    modeledOn: "plugins/integration-webhook-backend",
    example: "An action that writes a message to the run log and supports a dry run.",
    seeIt: {
      path: "/automations/new/blank",
      where: 'choose Add step, then Actions; it is in the list as "{{name}}: write message"',
    },
    dependencies: {
      backend: { host: ["@checkstack/automation-backend-api"] },
    },
  },
  {
    id: "storage-backend",
    label: "Storage adapter",
    description: "Where the platform keeps files (a bucket, a folder, a database).",
    packageTypes: ["backend"],
    namePrefix: "storage-",
    extensionPoint: {
      export: "storageAdapterExtensionPoint",
      package: "@checkstack/storage-backend-api",
      id: "storage.adapter",
    },
    modeledOn: "plugins/storage-local-backend",
    example: "An adapter that keeps objects in memory (replace it with your store).",
    seeIt: {
      path: "/settings/storage",
      where: "it is in the list of adapters",
    },
    dependencies: {
      backend: { host: ["@checkstack/storage-backend-api"] },
    },
  },
  {
    id: "cache-backend",
    label: "Cache backend",
    description: "Where the shared platform cache lives (Redis, Memcached, ...).",
    packageTypes: ["backend"],
    namePrefix: "cache-",
    extensionPoint: {
      export: "cacheBackendExtensionPoint",
      package: "@checkstack/backend-api",
      id: "cache.backend",
    },
    modeledOn: "plugins/cache-memory-backend",
    example: "A backend that keeps entries in a Map with a per-entry TTL.",
    seeIt: {
      path: "/settings/queue-and-cache/cache",
      where: "open the Cache provider list",
    },
    dependencies: {
      backend: { host: ["@checkstack/cache-api"] },
    },
  },
  {
    id: "queue-backend",
    label: "Queue backend",
    description: "Where background jobs are queued (BullMQ on Redis, a database, ...).",
    packageTypes: ["backend"],
    namePrefix: "queue-",
    extensionPoint: {
      export: "queueBackendExtensionPoint",
      package: "@checkstack/backend-api",
      id: "queue.backend",
    },
    modeledOn: "plugins/queue-memory-backend",
    example:
      "A first-in first-out queue with consumer groups and retries, without recurring jobs.",
    seeIt: {
      path: "/settings/queue-and-cache",
      where: "open the Queue provider list",
    },
    dependencies: {
      backend: { host: ["@checkstack/queue-api"] },
    },
  },
  {
    id: "secrets-backend",
    label: "Secrets backend",
    description: "Where secret values are resolved from (a vault, a cloud secret manager).",
    packageTypes: ["backend"],
    namePrefix: "secrets-",
    extensionPoint: {
      export: "secretBackendExtensionPoint",
      package: "@checkstack/secrets-backend-api",
      id: "secrets.backend",
    },
    modeledOn: "plugins/secrets-backend-vault",
    example: "A read-only backend that resolves secrets from environment variables.",
    seeIt: {
      path: "/settings/secrets/backend/setup",
      where: "it is in the list of storage backends",
    },
    dependencies: {
      backend: {
        host: ["@checkstack/secrets-backend-api", "@checkstack/secrets-common"],
      },
    },
  },
  {
    id: "speech-engine",
    label: "Speech engine",
    description: "A speech-to-text or text-to-speech engine for voice calls.",
    packageTypes: ["backend"],
    namePrefix: "speech-",
    extensionPoint: {
      export: "ttsEngineExtensionPoint",
      package: "@checkstack/voice-backend-api",
      id: "voice.ttsEngine",
    },
    modeledOn: "plugins/speech-espeak-backend",
    example:
      "A text-to-speech engine that returns a tone per word and a speech-to-text engine that reports itself unavailable until you wire your recognizer in.",
    seeIt: {
      path: "/settings/voice/speech",
      where: "it is in the speech library",
    },
    dependencies: {
      backend: { host: ["@checkstack/voice-backend-api"] },
    },
  },
  {
    id: "status-widget",
    label: "Status-page widget",
    description:
      "A block for public status pages: a typed config, a public-safe resolver and a renderer.",
    packageTypes: ["common", "backend", "frontend"],
    namePrefix: "status-widget-",
    extensionPoint: {
      export: "statusWidgetTypeExtensionPoint",
      package: "@checkstack/status-page-backend-api",
      id: "statuspage.widgetType",
    },
    modeledOn: "core/announcement-backend and core/announcement-frontend",
    example: "A widget that shows a configurable headline and message.",
    seeIt: {
      path: "/status-pages/new",
      where: "create a page, then choose Add a block",
    },
    dependencies: {
      common: { host: [] },
      backend: { host: ["@checkstack/status-page-backend-api"] },
      frontend: { host: ["@checkstack/status-page-common", "@checkstack/ui"] },
    },
  },
  {
    id: "dashboard-widget",
    label: "Dashboard widget",
    description:
      "A widget users place on dashboards: described to AI agents and drawn by the frontend.",
    packageTypes: ["common", "backend", "frontend"],
    namePrefix: "dashboard-widget-",
    extensionPoint: {
      export: "dashboardBlockExtensionPoint",
      package: "@checkstack/dashboards-backend-api",
      id: "dashboards.block",
    },
    modeledOn: "core/announcement-backend and core/announcement-frontend",
    example: "A widget that greets the signed-in team with a configurable text.",
    seeIt: {
      path: "/dashboards",
      where: "create a dashboard, then add a widget panel",
    },
    dependencies: {
      common: { host: ["@checkstack/dashboards-common"] },
      backend: { host: ["@checkstack/dashboards-backend-api", "@checkstack/dashboards-common"] },
      frontend: { host: ["@checkstack/ui"] },
    },
  },
  {
    id: "flow-node-type",
    label: "Call-flow node type",
    description:
      "A node call flows can use: its config, output ports and what it says or asks.",
    packageTypes: ["backend"],
    namePrefix: "flow-node-",
    extensionPoint: {
      export: "flowNodeTypeExtensionPoint",
      package: "@checkstack/voice-backend-api",
      id: "voice.flowNodeType",
    },
    modeledOn: "core/voice-backend (the built-in node types)",
    example: "A node that asks the caller to press 1 to confirm and routes the answer.",
    seeIt: {
      path: "/settings/voice/builder/new",
      where: 'it is in the list of steps as "{{name}}: confirm"',
    },
    dependencies: {
      backend: { host: ["@checkstack/voice-backend-api"] },
    },
  },
];

const FAMILIES_BY_ID: ReadonlyMap<string, PluginFamily> = new Map(
  PLUGIN_FAMILIES.map((family) => [family.id, family]),
);

/** The registered family, or a readable error listing the valid ids. */
export function getFamily({ id }: { id: string }): PluginFamily {
  const family = FAMILIES_BY_ID.get(id);
  if (!family) {
    throw new Error(
      `Unknown plugin family '${id}'. Valid families: ${FAMILY_IDS.join(", ")}.`,
    );
  }
  return family;
}

/**
 * The plugin base name for a family: `acme` becomes `healthcheck-acme`; a name
 * that already carries the prefix is kept. The result is the plugin id and the
 * stem of every package name (`<base>-backend`).
 */
export function familyBaseName({
  family,
  name,
}: {
  family: PluginFamily;
  name: string;
}): string {
  const baseName = name.startsWith(family.namePrefix)
    ? name
    : `${family.namePrefix}${name}`;
  const parsed = pluginIdSchema.safeParse(baseName);
  if (!parsed.success) {
    throw new Error(
      `'${baseName}' is not a valid plugin id for the ${family.id} family: ${parsed.error.issues[0]?.message ?? "invalid"}.`,
    );
  }
  return baseName;
}

/** The name after the family prefix (`healthcheck-acme` -> `acme`), used for the contributed id. */
export function familyLocalName({
  family,
  baseName,
}: {
  family: PluginFamily;
  baseName: string;
}): string {
  return baseName.startsWith(family.namePrefix)
    ? baseName.slice(family.namePrefix.length)
    : baseName;
}

/** The sentence that says where to see a plugin of the family in the dev server. */
export function familySeeIt({
  family,
  title,
}: {
  family: PluginFamily;
  /** The contribution's display name (`Acme`). */
  title: string;
}): { url: string; where: string } {
  return {
    url: `http://localhost:5173${family.seeIt.path}`,
    where: family.seeIt.where.replaceAll("{{name}}", title),
  };
}

/** The one-line summary the CLIs list: `healthcheck-strategy  Health-check strategy`. */
export function describeFamilies(): string[] {
  const width = Math.max(...PLUGIN_FAMILIES.map((family) => family.id.length));
  return PLUGIN_FAMILIES.map(
    (family) => `${family.id.padEnd(width)}  ${family.label}`,
  );
}
