import { ORPCError } from "@orpc/server";
import type { LegacyApi } from "@checkstack/backend-api";

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  // 0.x kept an archived chat and its messages. A delete does not, so an old
  // client must ask for it by name instead of losing the chat silently.
  archiveConversation: async () => {
    throw new ORPCError("BAD_REQUEST", {
      message:
        "Chats can no longer be archived. Delete a chat and its messages with ai.deleteConversation.",
    });
  },
};
