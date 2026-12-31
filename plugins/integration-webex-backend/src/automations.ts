import {
  withBoundedBody,
  boundedFetch,
} from "@checkstack/backend-api";
/**
 * Webex action — post a markdown message to a Webex room.
 *
 * Replaces the legacy `webexProvider.deliver`. Template expansion is
 * handled by the dispatch engine, so `config.markdown` is already the
 * final string by the time `execute` runs.
 */
import { defineAction, defineArtifactType, type DefinedAction } from "@checkstack/automation-backend-api";
import { z } from "zod";
import { dryRunPlan, dryRunProblems, redactHeaders } from "@checkstack/automation-backend-api";
import { connectionStoreRef } from "@checkstack/integration-backend-api";
import {
  APP_DOC_SLUGS,
  defineAccessRule,
  docsPath,
  extractErrorMessage,
  configString,
  Versioned,
  type Logger,
  noLongerExistsText,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

import {
  WEBEX_RESOLVERS,
  WEBEX_PROVIDER_QUALIFIED_ID,
  webexProvider,
} from "./provider";

/**
 * Access rule a runAs service account must hold to post Webex messages from an
 * automation. Enforced by the dispatch engine before the action runs.
 */
export const webexAccess = {
  postMessage: defineAccessRule({ plugin: pluginMetadata, resource: "post_message", label: "Webex message", labelPlural: "Webex messages", level: "manage", description: "Post Webex messages from an automation" }),
};

const WEBEX_API_BASE = "https://webexapis.com/v1";

const webexMessageDataSchema = z.object({
  messageId: z.string(),
  roomId: z.string(),
});

export const webexMessageArtifactType = defineArtifactType({
  id: "message",
  label: "Webex message",
  description: "A message posted to a Webex room",
  schema: webexMessageDataSchema,
});

export const webexPostMessageConfigSchema = z.object({
  connectionId: configString({
    "x-options-resolver": WEBEX_RESOLVERS.CONNECTION_OPTIONS,
    "x-help": {
      summary: "The saved Webex connection this step posts with.",
      details:
        "Connections are set up once under Settings. The space list loads through it, so choose it first.",
      docsPath: docsPath({ slug: APP_DOC_SLUGS.integrations }),
    },
  })
    .min(1)
    .max(128)
    .describe("Webex connection").meta({ title: "Webex connection" }),
  roomId: configString({
    "x-options-resolver": WEBEX_RESOLVERS.ROOM_OPTIONS,
    "x-depends-on": ["connectionId"],
    "x-help": {
      summary: "The Webex space that receives the message.",
      details:
        "Only group spaces the connection's bot belongs to are listed (the first 100). Add the bot to the space first, or switch to a template and paste the room id.",
    },
  })
    .min(1)
    .max(512)
    .describe("Target Webex space").meta({ title: "Webex space" }),
  markdown: configString({
    "x-editor-types": ["raw"],
    "x-help": {
      summary: "The message, in Webex markdown. {{ }} templates are allowed.",
      example: "**{{ trigger.payload.systemName }}** is degraded: {{ trigger.payload.healthyChecks }}/{{ trigger.payload.totalChecks }} checks pass.",
    },
  })
    .min(1)
    .max(7439)
    .describe("Markdown message body"),
});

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
    const answer = await boundedFetch(request.url, {
      method: request.method,
      headers: request.headers,
      body: JSON.stringify(request.body),
      signal: AbortSignal.timeout(10_000),
    });
    const response = withBoundedBody({ response: answer, maxBytes: 1024 * 1024 });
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

export function createWebexActions(): DefinedAction[] {
  const postMessage = defineAction({
    id: "post_message",
    label: "Post Webex message",
    description: "Send a markdown message to a Webex space",
    category: "Webex",
    icon: "MessageSquare",
    connectionProviderId: WEBEX_PROVIDER_QUALIFIED_ID,
    requiredAccessRules: [
      webexAccess.postMessage
    ],
    config: new Versioned({
      version: 1,
      schema: webexPostMessageConfigSchema,
    }),
    produces: webexMessageArtifactType,
    // Reads only the redacted connection (no credential resolution, no
    // network) and reports the request that would be sent.
    dryRun: async ({ config, getService }) => {
      const connectionStore = await getService(connectionStoreRef);
      const connection = await connectionStore.getConnection(
        config.connectionId,
      );
      if (!connection) {
        return dryRunProblems({
          problems: [noLongerExistsText({ thing: "Webex connection" })],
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
      const connection = await connectionStore.getConnectionForProvider({
        provider: webexProvider,
        connectionId: config.connectionId,
      });
      if (!connection) {
        return {
          ok: false,
          error: noLongerExistsText({ thing: "Webex connection" }),
        };
      }
      const result = await postWebexMessage({
        botToken: connection.config.botToken,
        roomId: config.roomId,
        markdown: config.markdown,
        logger,
      });
      if (!result.success) {
        return { ok: false, error: result.error };
      }
      logger.info(`Posted Webex message ${result.messageId}`);
      return {
        ok: true,
        externalId: result.messageId,
        artifact: { messageId: result.messageId, roomId: config.roomId },
      };
    },
  });
  return [postMessage];
}
