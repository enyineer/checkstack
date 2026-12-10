/**
 * Webex action — post a markdown message to a Webex room.
 *
 * Replaces the legacy `webexProvider.deliver`. Template expansion is
 * handled by the dispatch engine, so `config.markdown` is already the
 * final string by the time `execute` runs.
 */
import { z } from "zod";
import { configString, Versioned, type Logger } from "@checkstack/backend-api";
import {
  dryRunPlan,
  dryRunProblems,
  redactHeaders,
  type ActionDefinition,
} from "@checkstack/automation-backend";
import { connectionStoreRef } from "@checkstack/integration-backend";
import {
  defineAccessRule,
  extractErrorMessage,
  qualifyAccessRuleId,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

import {
  WEBEX_RESOLVERS,
  WEBEX_PROVIDER_QUALIFIED_ID,
  type WebexConnectionConfig,
} from "./provider";

/**
 * Access rule a runAs service account must hold to post Webex messages from an
 * automation. Enforced by the dispatch engine before the action runs.
 */
export const webexAccess = {
  postMessage: defineAccessRule(pluginMetadata, { resource: "post_message", level: "manage", description: "Post Webex messages from an automation" }),
};
export const webexAccessRules = Object.values(webexAccess);

const WEBEX_API_BASE = "https://webexapis.com/v1";

const webexMessageDataSchema = z.object({
  messageId: z.string(),
  roomId: z.string(),
});

export const webexMessageArtifactType = {
  id: "message",
  displayName: "Webex message",
  description: "A message posted to a Webex room",
  schema: webexMessageDataSchema,
} as const;

export const webexPostMessageConfigSchema = z.object({
  connectionId: configString({
    "x-options-resolver": WEBEX_RESOLVERS.CONNECTION_OPTIONS,
  })
    .min(1)
    .max(128)
    .describe("Webex connection"),
  roomId: configString({
    "x-options-resolver": WEBEX_RESOLVERS.ROOM_OPTIONS,
    "x-depends-on": ["connectionId"],
  })
    .min(1)
    .max(512)
    .describe("Target Webex space"),
  markdown: configString({ "x-editor-types": ["raw"] })
    .min(1)
    .max(7439)
    .describe("Markdown message body"),
});

type WebexPostMessageConfig = z.infer<typeof webexPostMessageConfigSchema>;

/**
 * The exact request a Webex post sends. Shared by `execute` and `dryRun` so the
 * dry-run payload cannot drift from the real call.
 */
export function buildWebexRequest({
  botToken,
  roomId,
  markdown,
}: {
  botToken: string;
  roomId: string;
  markdown: string;
}): {
  method: "POST";
  url: string;
  headers: Record<string, string>;
  body: { roomId: string; markdown: string };
} {
  return {
    method: "POST",
    url: `${WEBEX_API_BASE}/messages`,
    headers: {
      Authorization: `Bearer ${botToken}`,
      "Content-Type": "application/json",
    },
    body: { roomId, markdown },
  };
}

async function postWebexMessage(params: {
  botToken: string;
  roomId: string;
  markdown: string;
  logger: Logger;
}): Promise<
  { success: true; messageId: string } | { success: false; error: string }
> {
  try {
    const request = buildWebexRequest(params);
    const response = await fetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const errorText = await response.text();
      return {
        success: false,
        error: `Webex API error (${response.status}): ${errorText.slice(0, 200)}`,
      };
    }
    const data = (await response.json()) as { id: string };
    return { success: true, messageId: data.id };
  } catch (error) {
    return {
      success: false,
      error: extractErrorMessage(error, "Unknown error"),
    };
  }
}

export function createWebexActions(): ActionDefinition<unknown, unknown>[] {
  const postMessage: ActionDefinition<
    WebexPostMessageConfig,
    z.infer<typeof webexMessageDataSchema>
  > = {
    id: "post_message",
    displayName: "Post Webex message",
    description: "Send a markdown message to a Webex space",
    category: "Webex",
    icon: "MessageSquare",
    connectionProviderId: WEBEX_PROVIDER_QUALIFIED_ID,
    requiredAccessRules: [
      qualifyAccessRuleId(pluginMetadata, webexAccess.postMessage),
    ],
    config: new Versioned({
      version: 1,
      schema: webexPostMessageConfigSchema,
    }),
    produces: "message",
    // Reads only the redacted connection (no credential resolution, no
    // network) and reports the request that would be sent.
    dryRun: async ({ config, getService }) => {
      const connectionStore = await getService(connectionStoreRef);
      const connection = await connectionStore.getConnection(
        config.connectionId,
      );
      if (!connection) {
        return dryRunProblems({
          problems: [`Webex connection not found: ${config.connectionId}`],
        });
      }
      if (connection.providerId !== WEBEX_PROVIDER_QUALIFIED_ID) {
        return dryRunProblems({
          problems: [
            `Connection "${connection.name}" is not a Webex connection (provider ${connection.providerId}).`,
          ],
        });
      }
      const request = buildWebexRequest({
        botToken: "<bot token of the connection>",
        roomId: config.roomId,
        markdown: config.markdown,
      });
      return dryRunPlan({
        summary: `Would post a Webex message to space ${config.roomId} using connection "${connection.name}". Nothing was sent.`,
        payload: {
          method: request.method,
          url: request.url,
          headers: redactHeaders({ headers: request.headers }),
          body: request.body,
        },
      });
    },
    // Fetch the connection store lazily here rather than baking it in
    // at registration time: integration-backend registers
    // `connectionStoreRef` inside its own `init()`, so the topological
    // sort can't statically order this plugin's init after that.
    execute: async ({ config, logger, getService }) => {
      const connectionStore = await getService(connectionStoreRef);
      const connection = await connectionStore.getConnectionWithCredentials(
        config.connectionId,
      );
      if (!connection) {
        return {
          success: false,
          error: `Webex connection not found: ${config.connectionId}`,
        };
      }
      const connConfig = connection.config as WebexConnectionConfig;
      const result = await postWebexMessage({
        botToken: connConfig.botToken,
        roomId: config.roomId,
        markdown: config.markdown,
        logger,
      });
      if (!result.success) {
        return { success: false, error: result.error };
      }
      logger.info(`Posted Webex message ${result.messageId}`);
      return {
        success: true,
        externalId: result.messageId,
        artifact: { messageId: result.messageId, roomId: config.roomId },
      };
    },
  };
  return [postMessage as ActionDefinition<unknown, unknown>];
}
