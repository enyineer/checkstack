/**
 * Teams action — post a message to a Microsoft Teams channel.
 *
 * The operator writes the message body (templates are filled in by the
 * dispatch engine); this action wraps it in a minimal Adaptive Card and sends
 * it to the connection's Teams workflow.
 */
import { defineAction, defineArtifactType, type DefinedAction } from "@checkstack/automation-backend-api";
import { z } from "zod";
import { dryRunPlan, dryRunProblems } from "@checkstack/automation-backend-api";
import { connectionStoreRef } from "@checkstack/integration-backend-api";
import {
  APP_DOC_SLUGS,
  defineAccessRule,
  docsPath,
  configString,
  migrationChain,
  Versioned,
  noLongerExistsText,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

import {
  TEAMS_RESOLVERS,
  TEAMS_PROVIDER_QUALIFIED_ID,
  teamsProvider,
} from "./provider";
import {
  buildAdaptiveCard,
  buildWorkflowMessage,
  MISSING_WEBHOOK_URL,
  postTeamsCard,
  type TeamsTransport,
} from "./teams-webhook";

/**
 * Access rule a runAs service account must hold to post Teams messages from an
 * automation. The dispatch engine enforces it before the action runs, so the
 * capability is granted deliberately to a service account's role rather than
 * implied by being able to author automations.
 */
export const teamsAccess = {
  postMessage: defineAccessRule({ plugin: pluginMetadata, resource: "post_message", label: "Teams message", labelPlural: "Teams messages", level: "manage", description: "Post Microsoft Teams messages from an automation" }),
};

const teamsMessageDataSchema = z.object({
  connectionId: z
    .string()
    .nullable()
    .describe("The connection it was sent with (null for a message of an earlier version)"),
  sentAt: z
    .string()
    .nullable()
    .describe("When Teams accepted it, as an ISO timestamp (null for a message of an earlier version)"),
});

interface TeamsMessageV1 {
  messageId: string;
  teamId: string;
  channelId: string;
}

export const teamsMessageArtifactType = defineArtifactType({
  id: "message",
  label: "Teams message",
  description: "A message posted to a Teams channel",
  schema: new Versioned({
    version: 2,
    schema: teamsMessageDataSchema,
    migrations: migrationChain<TeamsMessageV1>({
      examples: [{ messageId: "1", teamId: "team", channelId: "channel" }],
    }).step({
      fromVersion: 1,
      toVersion: 2,
      description: "A workflow does not tell the id of the message",
      migrate: () => ({ connectionId: null, sentAt: null }),
    }),
  }),
});

export const teamsPostMessageConfigSchema = z.object({
  connectionId: configString({
    "x-options-resolver": TEAMS_RESOLVERS.CONNECTION_OPTIONS,
    "x-help": {
      summary: "The saved Microsoft Teams connection this step posts with.",
      details:
        "Connections are set up once under Settings. Each one posts to one channel, so this also decides where the message appears.",
      docsPath: docsPath({ slug: APP_DOC_SLUGS.integrations }),
    },
  })
    .min(1)
    .max(128)
    .describe("Teams connection").meta({ title: "Teams connection" }),
  title: configString({
    "x-editor-types": ["raw"],
    "x-help": {
      summary: "A bold heading shown above the message.",
      example: "{{ trigger.payload.systemName }} is degraded",
    },
  })
    .max(512)
    .optional()
    .describe("Card title"),
  body: configString({
    "x-editor-types": ["raw"],
    "x-help": {
      summary: "The message text. {{ }} templates are allowed.",
      details:
        "Teams cards support basic markdown only: bold, italic, lists and links. Headings and tables show as plain text.",
      example: "**{{ trigger.payload.systemName }}**: {{ trigger.payload.healthyChecks }}/{{ trigger.payload.totalChecks }} checks pass",
    },
  })
    .min(1)
    .max(28_000)
    .describe("Message body — supports markdown"),
});

/** Version 1 also named the team and the channel; now the connection does. */
type TeamsPostMessageConfigV1 = z.input<typeof teamsPostMessageConfigSchema> & {
  teamId?: string;
  channelId?: string;
};

export function createTeamsActions(transport: TeamsTransport = {}): DefinedAction[] {
  const postMessage = defineAction({
    id: "post_message",
    label: "Post Teams message",
    description: "Send a message to a Teams channel",
    category: "Microsoft Teams",
    icon: "MessageSquareMore",
    connectionProviderId: TEAMS_PROVIDER_QUALIFIED_ID,
    requiredAccessRules: [
      teamsAccess.postMessage
    ],
    config: new Versioned({
      version: 2,
      schema: teamsPostMessageConfigSchema,
      migrations: migrationChain<TeamsPostMessageConfigV1>({
        examples: [{ connectionId: "c", teamId: "team", channelId: "channel", body: "Hello" }],
      }).step({
        fromVersion: 1,
        toVersion: 2,
        description: "The connection decides the channel",
        migrate: ({ teamId: _teamId, channelId: _channelId, ...rest }) => rest,
      }),
    }),
    produces: teamsMessageArtifactType,
    // Reads only the redacted connection: no credential is resolved and nothing
    // leaves the platform. Reports the message that would be sent.
    dryRun: async ({ config, getService }) => {
      const connectionStore = await getService(connectionStoreRef);
      const connection = await connectionStore.getConnection(
        config.connectionId,
      );
      if (!connection) {
        return dryRunProblems({
          problems: [noLongerExistsText({ thing: "Teams connection" })],
        });
      }
      if (connection.providerId !== TEAMS_PROVIDER_QUALIFIED_ID) {
        return dryRunProblems({
          problems: [
            `Connection "${connection.name}" is not a Teams connection (provider ${connection.providerId}).`,
          ],
        });
      }
      if (!connection.storedSecretFields.includes("webhookUrl")) {
        return dryRunProblems({ problems: [MISSING_WEBHOOK_URL] });
      }
      return dryRunPlan({
        summary: `Would post a Teams message using connection "${connection.name}". Nothing was sent.`,
        payload: {
          method: "POST",
          url: "<workflow URL of the connection>",
          body: buildWorkflowMessage({
            card: buildAdaptiveCard({ title: config.title, body: config.body }),
          }),
        },
      });
    },
    // Fetch the connection store lazily here rather than baking it in
    // at registration time: integration-backend registers
    // `connectionStoreRef` inside its own `init()`, so the topological
    // sort can't statically order this plugin's init after that. By
    // execute time every plugin has finished init + afterPluginsReady,
    // so `getService(connectionStoreRef)` is always resolvable.
    execute: async ({ config, logger, getService }) => {
      const connectionStore = await getService(connectionStoreRef);
      const connection = await connectionStore.getConnectionForProvider({
        provider: teamsProvider,
        connectionId: config.connectionId,
      });
      if (!connection) {
        return {
          ok: false,
          error: noLongerExistsText({ thing: "Teams connection" }),
        };
      }
      const result = await postTeamsCard({
        webhookUrl: connection.config.webhookUrl,
        card: buildAdaptiveCard({ title: config.title, body: config.body }),
        logger,
        transport,
      });
      if (!result.success) {
        return { ok: false, error: result.error, retryAfterMs: result.retryAfterMs };
      }
      logger.info(`Posted a Teams message with connection "${connection.name}"`);
      return {
        ok: true,
        artifact: {
          connectionId: config.connectionId,
          sentAt: new Date().toISOString(),
        },
      };
    },
  });
  return [postMessage];
}
