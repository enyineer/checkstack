import {
  OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID,
  pluginMetadata,
} from "@checkstack/ai-common";
import type { AiModelConnections } from "@checkstack/ai-backend-api";
import { OpenAiCompatibleConnectionSchema } from "../openai-provider";
import type { ChatConnectionResolver } from "./chat-service";

const AI_PROVIDER_ID = `${pluginMetadata.pluginId}.${OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID}`;

/**
 * The model connection behind a connection id. Only a connection of the AI
 * provider counts: the id comes from a caller or a stored automation, and
 * another integration's credentials must never be sent to a model endpoint,
 * whatever their fields happen to look like. `describe` answers from the same
 * lookup, without the credentials.
 */
export function createChatConnectionResolver({
  getConnection,
}: {
  getConnection: (connectionId: string) => Promise<
    | { providerId: string; name: string; config: Record<string, unknown> }
    | undefined
  >;
}): ChatConnectionResolver & AiModelConnections {
  const lookup = async (connectionId: string) => {
    const connection = await getConnection(connectionId);
    if (connection?.providerId !== AI_PROVIDER_ID) return;
    const parsed = OpenAiCompatibleConnectionSchema.safeParse(connection.config);
    return parsed.success
      ? { name: connection.name, config: parsed.data }
      : undefined;
  };
  return {
    async resolve({ connectionId }) {
      const found = await lookup(connectionId);
      return found?.config;
    },
    async describe({ connectionId }) {
      const found = await lookup(connectionId);
      return found && { name: found.name };
    },
  };
}
