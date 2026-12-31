import {
  withBoundedBody,
  boundedFetch,
} from "@checkstack/backend-api";
import { z } from "zod";
import type { IntegrationProvider, GetConnectionOptionsParams, ConnectionOption } from "@checkstack/integration-backend-api";
import {
  defineForm,
  extractErrorMessage,
  field,
  type ConnectionTestOutcome,
  secret,
  Versioned,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";

// ─── Provider id ─────────────────────────────────────────────────────────

/** Local provider id (namespaced on registration to `{pluginId}.{id}`). */
export const WEBEX_PROVIDER_LOCAL_ID = "webex";

/**
 * Fully-qualified Webex provider id (`integration-webex.webex`). Derived from
 * the plugin's own `pluginMetadata` so it tracks the plugin id rather than a
 * hardcoded string. Automation actions set this as `connectionProviderId` so
 * the editor knows which integration provider backs their dropdowns, and it
 * matches the `qualifiedId` the integration provider registry assigns.
 */
export const WEBEX_PROVIDER_QUALIFIED_ID = `${pluginMetadata.pluginId}.${WEBEX_PROVIDER_LOCAL_ID}` as const;

// ─── Resolver names ─────────────────────────────────────────────────────

export const WEBEX_RESOLVERS = {
  /**
   * Site-wide Webex connections. Drives the connection picker on the Webex
   * action; the editor bridge resolves it via `listConnections` (no
   * connection is selected yet), not `getConnectionOptions`.
   */
  CONNECTION_OPTIONS: "connectionOptions",
  ROOM_OPTIONS: "roomOptions",
} as const;

// ─── Connection schema ──────────────────────────────────────────────────

export const WebexConnectionSchema = defineForm(
  z.object({
    botToken: field.ui(secret({ id: "botToken" }).max(4096), {
      label: "Bot access token",
      description: "The token developer.webex.com shows once when you create the bot.",
      help: {
        summary:
          "On developer.webex.com open My Webex Apps, create a bot and copy its Bot Access Token. It is shown only once.",
      },
      section: "bot",
    }),
  }),
  {
    sections: [
      {
        id: "bot",
        title: "Webex bot",
        description: "The bot that posts automation messages to Webex spaces.",
      },
    ],
  },
).schema;

export type WebexConnectionConfig = z.infer<typeof WebexConnectionSchema>;

// ─── Webex API helpers ──────────────────────────────────────────────────

const WEBEX_API_BASE = "https://webexapis.com/v1";
const MAX_WEBEX_RESPONSE_BYTES = 1024 * 1024;

interface WebexRoom {
  id: string;
  title: string;
  type: "direct" | "group";
}

async function fetchWebexRooms(
  botToken: string,
): Promise<
  { success: true; rooms: WebexRoom[] } | { success: false; error: string }
> {
  try {
    const answer = await boundedFetch(`${WEBEX_API_BASE}/rooms?type=group&max=100`, {
      headers: { Authorization: `Bearer ${botToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    const response = withBoundedBody({ response: answer, maxBytes: MAX_WEBEX_RESPONSE_BYTES });
    if (!response.ok) {
      return { success: false, error: `Webex API error: ${response.status}` };
    }
    const data = (await response.json()) as { items: WebexRoom[] };
    return { success: true, rooms: data.items ?? [] };
  } catch (error) {
    return { success: false, error: extractErrorMessage(error, "Unknown error") };
  }
}

async function testWebexConnection(
  botToken: string,
): Promise<
  { success: true; botName: string } | { success: false; error: string }
> {
  try {
    const answer = await boundedFetch(`${WEBEX_API_BASE}/people/me`, {
      headers: { Authorization: `Bearer ${botToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    const response = withBoundedBody({ response: answer, maxBytes: MAX_WEBEX_RESPONSE_BYTES });
    if (!response.ok) {
      return { success: false, error: `Webex API error: ${response.status}` };
    }
    const data = (await response.json()) as { displayName: string };
    return { success: true, botName: data.displayName };
  } catch (error) {
    return { success: false, error: extractErrorMessage(error, "Unknown error") };
  }
}

// ─── Provider definition (connection-only) ──────────────────────────────

export const webexProvider: IntegrationProvider<WebexConnectionConfig> = {
  id: WEBEX_PROVIDER_LOCAL_ID,
  label: "Webex",
  description: "Send automation messages to Webex team spaces",
  icon: "MessageSquare",

  config: new Versioned({
    version: 1,
    schema: WebexConnectionSchema,
  }),

  documentation: {
    setupGuide: `
## Create a Webex Bot

1. Go to [developer.webex.com](https://developer.webex.com/) and sign in
2. Navigate to **My Webex Apps** > **Create a New App** > **Create a Bot**
3. Fill in the bot details and create
4. Copy the **Bot Access Token** (shown only once)

## Add Bot to Spaces

1. In the Webex app, open the space where you want to receive messages
2. Click the **Add People** button
3. Search for your bot's username and add it
    `.trim(),
  },

  async getConnectionOptions(
    params: GetConnectionOptionsParams<WebexConnectionConfig>,
  ): Promise<ConnectionOption[]> {
    const { resolverName, connectionId, getConnectionWithCredentials } = params;
    if (resolverName !== WEBEX_RESOLVERS.ROOM_OPTIONS) return [];
    const connection = await getConnectionWithCredentials(connectionId);
    if (!connection) return [];
    const result = await fetchWebexRooms(connection.config.botToken);
    // An empty list would read as "this bot is in no space".
    if (!result.success) throw new Error(result.error);
    return result.rooms.map((room) => ({ value: room.id, label: room.title }));
  },

  async testConnection({ config }): Promise<ConnectionTestOutcome> {
    try {
      const parsedConfig = WebexConnectionSchema.parse(config);
      const result = await testWebexConnection(parsedConfig.botToken);
      return result.success
        ? { ok: true, message: `Connected as bot: ${result.botName}` }
        : { ok: false, message: `Connection failed: ${result.error}` };
    } catch (error) {
      return {
        ok: false,
        message: `Validation failed: ${extractErrorMessage(error, "Invalid configuration")}`,
      };
    }
  },
};
