import { egressErrorText, Versioned } from "@checkstack/common";
import { failureOfStatus, buildPlainTextMessage, createWebhookFetch, notificationStrategyExtensionPoint, plainTextMessageFormat, toRichNotification, type NotificationPayload, type NotificationStrategy, type WebhookEgressOptions, readErrorText, urlHostForLog, validateWebhookUrl } from "@checkstack/notification-backend-api";
import { createBackendPlugin } from "@checkstack/backend-api";
import { pluginMetadata } from "./plugin-metadata";
import {
  backstageConfig,
  legacyUserConfigSchema,
  type BackstageConfig,
} from "./config";
import {
  ANNOTATION_FIELD,
  BACKSTAGE_TIMEOUT_MS,
  BackstageAddressSchema,
  BackstageTeamAddressSchema,
  CATALOG_MAX_RESPONSE_BYTES,
  DIRECTORY_FIELDS,
  addressFromSubject,
  listCatalogUsers,
  lookupCatalogUser,
  parseEntityRefInput,
  parseRecipientRef,
  searchCatalogGroups,
  type BackstageAddress,
  type BackstageTeamAddress,
} from "./catalog";
import { adminInstructions, teamInstructions, userInstructions } from "./instructions";

/** The fixed topic of in-between updates (exclude it from Backstage email). */
export const UPDATE_TOPIC = "checkstack.update";

/**
 * Maps Checkstack importance levels to Backstage severity levels.
 */
function mapImportanceToSeverity(
  importance: "info" | "warning" | "critical",
): "low" | "normal" | "high" | "critical" {
  switch (importance) {
    case "info": {
      return "normal";
    }
    case "warning": {
      return "high";
    }
    case "critical": {
      return "critical";
    }
    default: {
      return "normal";
    }
  }
}

/**
 * The Backstage `topic` of a message: the alert's own topic for the first
 * message and the recovery, the fixed {@link UPDATE_TOPIC} in between (so an
 * email processor can drop updates with `excludedTopics`).
 *
 * Backstage's email processor matches a topic with `excludedTopics` by exact,
 * case-sensitive array membership, with no wildcard
 * (`plugins/notifications-backend/src/service/router.ts`, `filterProcessors`:
 * `filters.excludedTopics.includes(payload.topic)`). Users therefore list the
 * exact strings, e.g. `checkstack.update` and `checkstack.<plugin id>.<alert id>`.
 */
export function topicFor({ notification }: { notification: NotificationPayload }): string {
  if (notification.thread?.event === "update") return UPDATE_TOPIC;
  return `checkstack.${notification.alertType ?? notification.type}`;
}

/** Strip the trailing slash of the configured backend URL. */
const baseOf = (config: BackstageConfig): string | undefined =>
  config.baseUrl?.replace(/\/$/, "");

/**
 * Build the Backstage strategy. `egress` is a test seam: production passes
 * nothing (real DNS + the pinned transport); tests inject a DNS / `fetch` stub
 * so they never touch the network.
 */
function createBackstageStrategy({
  egress = {},
}: {
  egress?: WebhookEgressOptions;
} = {}): NotificationStrategy<
  BackstageConfig,
  undefined,
  undefined,
  BackstageTeamAddress,
  BackstageAddress
> {
  const catalogArgs = ({
    config,
    logger,
  }: {
    config: BackstageConfig;
    logger: Parameters<typeof createWebhookFetch>[0]["logger"];
  }) => {
    const baseUrl = baseOf(config);
    if (!baseUrl || !config.token) {
      throw new Error("Backstage is not configured: enter the backend URL and token first.");
    }
    return {
      baseUrl,
      token: config.token,
      fetchFn: createWebhookFetch({ logger, maxResponseBytes: CATALOG_MAX_RESPONSE_BYTES, ...egress }),
      logger,
    };
  };

  return {
    id: "backstage",
    label: "Backstage",
    description: "Get notifications in your Backstage portal",
    icon: "LayoutDashboard",

    config: backstageConfig,

    // Each person's Backstage user is a proven identity (sign-in, a code sent
    // to their inbox, or an admin-vouched mapping), never a guess.
    // Backstage notifications are plain text.
    messageFormat: plainTextMessageFormat,

    // Team groups, a proven personal address, and one entry per thread key
    // updated in place (`scope`).
    capabilities: { team: true, personal: true, threads: true },

    contactResolution: { type: "identity" },

    personal: {
      address: BackstageAddressSchema,
      describe: ({ address }) => address.entityRef,
      contact: ({ address }) => address.entityRef,
      parseInput: ({ input }) => parseEntityRefInput({ input }),
      inputHint: "user:default/jane.doe",
      login: ({ config }) => {
        const baseUrl = baseOf(config);
        if (!baseUrl) return;
        const client = config.oauthClientId
          ? {
              type: "static" as const,
              clientId: config.oauthClientId,
              ...(config.oauthClientSecret ? { clientSecret: config.oauthClientSecret } : {}),
            }
          : config.useClientIdMetadataDocument
            ? { type: "metadata-document" as const }
            : undefined;
        if (!client) return;
        return {
          discoveryUrl: `${baseUrl}/api/auth/.well-known/openid-configuration`,
          client,
          scopes: ["openid"],
          // Backstage issues its own user token as the ID token: audience
          // `backstage`, no nonce (verified against 1.57 in the smoke test).
          audiences: [
            ...(client.type === "static" ? [client.clientId] : []),
            "backstage",
          ],
          nonce: "if-present",
          toAddress: ({ claims }) => addressFromSubject({ sub: claims.sub }),
        };
      },
      directory: {
        fields: DIRECTORY_FIELDS,
        emailField: "spec.profile.email",
        customField: ANNOTATION_FIELD,
        list: ({ config, cursor, fields, logger }) =>
          listCatalogUsers({ ...catalogArgs({ config, logger }), cursor, fields }),
        lookup: ({ config, address, fields, logger }) =>
          lookupCatalogUser({ ...catalogArgs({ config, logger }), address, fields }),
      },
      legacy: {
        fromUserConfig: ({ userConfig }) => {
          const parsed = legacyUserConfigSchema.safeParse(userConfig);
          const ref = parsed.success ? parsed.data.entityRef?.trim() : undefined;
          return ref ? parseEntityRefInput({ input: ref }) : undefined;
        },
        guess: ({ email, config }) => {
          const prefix = config.legacyEntityPrefix ?? "user:default/";
          const local = email.split("@")[0]?.toLowerCase();
          return local ? parseEntityRefInput({ input: `${prefix}${local}` }) : undefined;
        },
      },
    },

    // A team channel is a Backstage group: Backstage delivers to every
    // member's inbox. The picker searches the catalog's groups.
    team: {
      address: new Versioned({ version: 1, schema: BackstageTeamAddressSchema }),
      describe: ({ address }) => address.entityRef,
      toRecipient: ({ address }) => ({ contact: address.entityRef, userConfig: undefined }),
      list: async ({ strategyConfig, query, logger }) =>
        searchCatalogGroups({ ...catalogArgs({ config: strategyConfig, logger }), query }),
      instructions: teamInstructions,
    },

    // Both are optional fields so that a half-filled form can be saved.
    isConfigured: ({ config }) => Boolean(baseOf(config) && config.token),

    adminInstructions,
    userInstructions,

    async send({ contact, notification, strategyConfig, logger }) {
      const baseUrl = baseOf(strategyConfig);
      if (!baseUrl || !strategyConfig.token) {
        return {
          ok: false,
          failure: "permanent",
          error: "Backstage is not configured. Please configure baseUrl and token.",
        };
      }
      // A person's proven user ref, or a team channel's group ref.
      const address = parseRecipientRef({ contact });
      if (!address) {
        return { ok: false, failure: "permanent", error: `Not a Backstage user or group ref: ${contact}` };
      }

      // Backstage's notifications plugin takes one description string and one
      // link, so the shared plain-text rendering becomes the description.
      const rich = toRichNotification({ notification });
      const description = buildPlainTextMessage({ notification, includeLink: false });
      const scope = notification.thread?.key;
      const payload = {
        recipients: { type: "entity" as const, entityRef: address.entityRef },
        payload: {
          title: notification.title,
          description,
          ...(rich.link && { link: rich.link.url }),
          severity: mapImportanceToSeverity(notification.importance),
          topic: topicFor({ notification }),
          // One inbox entry per thread, updated in place.
          ...(scope ? { scope } : {}),
        },
      };

      const url = `${baseUrl}/api/notifications/notifications`;
      // SSRF guard: `baseUrl` is a configured arbitrary host. Reject it up
      // front if it resolves to an internal/reserved address; the pinned
      // fetch below also refuses redirects.
      const validation = await validateWebhookUrl({ url, lookupFn: egress.lookupFn });
      if (!validation.ok) {
        logger?.warn?.(
          `Blocked Backstage delivery to ${urlHostForLog({ url })}: ${validation.error}`,
        );
        return { ok: false, failure: validation.failure, error: validation.error };
      }

      try {
        const webhookFetch = createWebhookFetch({ logger, ...egress });
        const response = await webhookFetch(url, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${strategyConfig.token}`,
          },
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout(BACKSTAGE_TIMEOUT_MS),
        });
        if (!response.ok) {
          const errorText = await readErrorText({ response, maxBytes: 500 });
          logger?.error?.("Backstage API error", { status: response.status, error: errorText });
          return {
            ok: false,
            failure: failureOfStatus({ status: response.status }),
            error: `Backstage API error: ${response.status} - ${errorText}`,
          };
        }

        // The router answers with the created notifications (an array).
        let externalId: string | undefined;
        try {
          const result: unknown = await response.json();
          const first: unknown = Array.isArray(result) ? result[0] : result;
          if (first && typeof first === "object" && "id" in first && typeof first.id === "string") {
            externalId = first.id;
          }
        } catch {
          // Not JSON: the notification was still accepted.
        }

        return {
          ok: true,
          ...(externalId && { externalId }),
          // A stored root makes the next message of the thread an `update`
          // (topic checkstack.update); the scope does the in-place update.
          ...(notification.thread
            ? { threadRoot: { externalId: externalId ?? scope ?? address.entityRef } }
            : {}),
        };
      } catch (error) {
        logger?.error?.("Failed to send notification to Backstage", {
          error: egressErrorText({ error }),
        });
        return { ok: false, failure: "retryable", error: egressErrorText({ error }) };
      }
    },
  };
}

const backstageStrategy = createBackstageStrategy();

export default createBackendPlugin({
  metadata: pluginMetadata,

  register(env) {
    env.registerInit({
      deps: {},
      init: async () => {
        env
          .getExtensionPoint(notificationStrategyExtensionPoint)
          .register(backstageStrategy);
      },
    });
  },
});

/**
 * Internal exports for the package's own unit tests. Not part of the plugin's
 * public API surface.
 * @internal
 */
export { mapImportanceToSeverity, backstageStrategy, createBackstageStrategy };

/** @internal */
export {
  backstageConfigSchemaV1,
  backstageConfigSchemaV2,
  backstageConfig,
  type BackstageConfig,
} from "./config";