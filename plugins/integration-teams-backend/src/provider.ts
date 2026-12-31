import { z } from "zod";
import type { IntegrationProvider } from "@checkstack/integration-backend-api";
import {
  defineForm,
  field,
  migrationChain,
  secret,
  Versioned,
  type Logger,
} from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { buildAdaptiveCard, postTeamsCard, type TeamsTransport } from "./teams-webhook";

// ─── Provider id ─────────────────────────────────────────────────────────

/** Local provider id (namespaced on registration to `{pluginId}.{id}`). */
export const TEAMS_PROVIDER_LOCAL_ID = "teams";

/**
 * Fully-qualified Teams provider id (`integration-teams.teams`). Derived from
 * the plugin's own `pluginMetadata` so it tracks the plugin id rather than a
 * hardcoded string. Automation actions set this as `connectionProviderId` so
 * the editor knows which integration provider backs their dropdowns, and it
 * matches the `qualifiedId` the integration provider registry assigns.
 */
export const TEAMS_PROVIDER_QUALIFIED_ID = `${pluginMetadata.pluginId}.${TEAMS_PROVIDER_LOCAL_ID}` as const;

// ─── Resolver names ─────────────────────────────────────────────────────

export const TEAMS_RESOLVERS = {
  /**
   * Site-wide Teams connections. Drives the connection picker on the Teams
   * action; the editor bridge resolves it via `listConnections`.
   */
  CONNECTION_OPTIONS: "connectionOptions",
} as const;

// ─── Connection schema ──────────────────────────────────────────────────

/** Version 1: an app registration, which Microsoft never let post messages. */
interface TeamsConnectionConfigV1 {
  tenantId: string;
  clientId: string;
  clientSecret: string;
}

/**
 * The URL's form is checked where it is used (`postTeamsCard`), not here: the
 * stored value is a reference to the secret, and a connection migrated from
 * version 1 has none until somebody enters it.
 */
export const TeamsConnectionSchema = defineForm(
  z.object({
    webhookUrl: field.ui(secret({ id: "webhookUrl" }).max(4096), {
      label: "Workflow URL",
      description: "The address Teams gives a workflow that posts to one channel. Anyone who has it can post there.",
      help: {
        summary:
          "In Teams, open the menu next to the channel, choose Workflows, add the template that sends webhook alerts to a channel, and copy the URL it shows at the end.",
      },
      placeholder: "https://...",
      section: "channel",
    }),
  }),
  {
    sections: [
      {
        id: "channel",
        title: "Teams channel",
        description: "The channel that receives the messages. Create one connection for each channel.",
      },
    ],
  },
).schema;

export type TeamsConnectionConfig = z.infer<typeof TeamsConnectionSchema>;

// `testConnection` receives no logger; its result carries the reason instead.
const silentLogger: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
};

// ─── Provider definition (connection-only) ──────────────────────────────

export function createTeamsProvider(
  transport: TeamsTransport = {},
): IntegrationProvider<TeamsConnectionConfig> {
  return {
    id: TEAMS_PROVIDER_LOCAL_ID,
    label: "Microsoft Teams",
    description: "Send automation messages to Microsoft Teams channels",
    icon: "MessageSquareMore",

    config: new Versioned({
      version: 2,
      schema: TeamsConnectionSchema,
      migrations: migrationChain<TeamsConnectionConfigV1>({
        examples: [{ tenantId: "contoso.onmicrosoft.com", clientId: "client", clientSecret: "secret" }],
      }).step({
        fromVersion: 1,
        toVersion: 2,
        description: "Post through a Teams workflow; its URL has to be entered",
        migrate: () => ({ webhookUrl: "" }),
      }),
    }),

    documentation: {
      setupGuide: `
## Create a workflow for the channel

1. In Microsoft Teams, open the menu (**...**) next to the channel and choose **Workflows**
2. Search for **webhook** and pick the template that sends webhook alerts to a channel
3. Sign in if Teams asks, check the team and channel, and add the workflow
4. Copy the URL that Teams shows and paste it below

Create one connection for each channel. The workflow belongs to the person who created it, so add a second owner in Power Automate.

**Test connection** posts a short test message to the channel.
    `.trim(),
    },

    async testConnection({ config }) {
      const result = await postTeamsCard({
        webhookUrl: config.webhookUrl,
        card: buildAdaptiveCard({
          title: "Checkstack connection test",
          body: "This channel can receive messages from Checkstack.",
        }),
        logger: silentLogger,
        transport,
      });
      return result.success
        ? {
            ok: true,
            message: "Teams accepted a test message. Check that it appeared in the channel.",
          }
        : { ok: false, message: result.error };
    },
  };
}

export const teamsProvider = createTeamsProvider();
