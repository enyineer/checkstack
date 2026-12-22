import type { LegacyApi } from "@checkstack/backend-api";
import { z } from "zod";

/** 0.x calls to the unversioned API path (see `LegacyApi` in backend-api). */
export const legacyApi: LegacyApi = {
  deleteConversation: async ({ input, call }) => {
    const { archived } = z
      .object({ archived: z.boolean() })
      .parse(await call({ procedure: "archiveConversation", input }));
    return { deleted: archived };
  },
};
