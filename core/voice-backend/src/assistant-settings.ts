import { resolveText } from "@checkstack/common";
import { Versioned, type ConfigService } from "@checkstack/backend-api";
import type { AssistantSettings } from "@checkstack/voice-common";
import type { CallConversationEngine } from "@checkstack/voice-backend-api";
import { z } from "zod";

const SETTINGS_ID = "assistant-settings";
const settingsSchema = z.object({
  connectionId: z.string().min(1).max(200).nullable(),
});
const settingsConfig = new Versioned({ version: 1, schema: settingsSchema });

/**
 * Which AI connection voice calls use. One platform-config row (Postgres), so
 * every pod reads the same choice. Nothing is ever picked implicitly: with no
 * choice, calls speak their fixed texts and no AI request is made.
 */
export function createAssistantSettingsService({
  config,
  engine,
}: {
  config: Pick<ConfigService, "get" | "set">;
  engine: () => CallConversationEngine | undefined;
}) {
  async function chosenId(): Promise<string | undefined> {
    const stored = await config.get({
      id: SETTINGS_ID,
      config: settingsConfig,
    });
    return stored?.connectionId ?? undefined;
  }

  async function view(): Promise<AssistantSettings> {
    const assistant = engine();
    const connectionId = (await chosenId()) ?? null;
    if (!assistant) {
      return {
        engineInstalled: false,
        connectionId,
        connections: [],
        available: false,
        reason:
          "The AI plugin is not installed, so calls speak their fixed texts.",
      };
    }
    const listed = await assistant.listConnections().catch(() => []);
    const connections = listed.map((connection) => ({
      id: connection.id,
      label: resolveText(connection.label),
    }));
    const base = { engineInstalled: true, connectionId, connections };
    if (connectionId === null) {
      return {
        ...base,
        available: false,
        reason:
          connections.length === 0
            ? "No AI connection exists yet. Add an OpenAI-compatible connection under Settings > Integrations, then choose it here."
            : "No connection is chosen, so calls speak their fixed texts.",
      };
    }
    if (!connections.some((connection) => connection.id === connectionId)) {
      return {
        ...base,
        available: false,
        reason:
          "The chosen AI connection no longer exists. Choose another one.",
      };
    }
    const available = await assistant
      .isAvailable({ connectionId })
      .catch(() => false);
    return available
      ? { ...base, available: true }
      : {
          ...base,
          available: false,
          reason: "The chosen AI connection cannot be used right now.",
        };
  }

  return {
    /** The connection calls use right now, or undefined. */
    connectionId: chosenId,
    view,
    /** Save the choice (null clears it). Rejects a connection that does not exist. */
    async save({
      connectionId,
    }: {
      connectionId: string | null;
    }): Promise<AssistantSettings> {
      if (connectionId !== null) {
        const assistant = engine();
        const connections = assistant ? await assistant.listConnections() : [];
        if (!connections.some((connection) => connection.id === connectionId)) {
          throw new Error(
            `The AI connection "${connectionId}" does not exist.`,
          );
        }
      }
      await config.set({
        id: SETTINGS_ID,
        config: settingsConfig,
        data: { connectionId },
      });
      return view();
    },
  };
}

export type AssistantSettingsService = ReturnType<
  typeof createAssistantSettingsService
>;
