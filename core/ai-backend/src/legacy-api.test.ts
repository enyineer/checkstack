import { describe, expect, test } from "bun:test";
import { legacyApi } from "./legacy-api";

describe("the 0.x API of the assistant", () => {
  test("archiving a chat is refused, never turned into a delete", async () => {
    const called: string[] = [];
    const archive = legacyApi.archiveConversation;
    if (!archive) throw new Error("archiveConversation is not translated");
    await expect(
      archive({
        input: { id: "c1" },
        call: async ({ procedure }: { procedure: string }) => {
          called.push(procedure);
          return {};
        },
      } as unknown as Parameters<typeof archive>[0]),
    ).rejects.toThrow("Chats can no longer be archived");
    expect(called).toEqual([]);
  });
});
