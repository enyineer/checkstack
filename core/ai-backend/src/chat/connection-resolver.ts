import {
  OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID,
  pluginMetadata,
} from "@checkstack/ai-common";
import { OpenAiCompatibleConnectionSchema } from "../openai-provider";
import type { ChatConnectionResolver } from "./chat-service";

const AI_PROVIDER_ID = `${pluginMetadata.pluginId}.${OPENAI_COMPATIBLE_PROVIDER_LOCAL_ID}`;

/**
 * The model connection behind a connection id. Only a connection of the AI
 * provider counts: the id comes from a caller or a stored automation, and
 * another integration's credentials must never be sent to a model endpoint,
 * whatever their fields happen to look like.
 */
export function createChatConnectionResolver({
  getConnection,
}: {
  getConnection: (
    connectionId: string,
  ) => Promise<{ providerId: string; config: Record<string, unknown> } | undefined>;
}): ChatConnectionResolver {
  return {
    async resolve({ connectionId }) {
      const connection = await getConnection(connectionId);
      if (connection?.providerId !== AI_PROVIDER_ID) return;
      const parsed = OpenAiCompatibleConnectionSchema.safeParse(connection.config);
      return parsed.success ? parsed.data : undefined;
    },
  };
}
