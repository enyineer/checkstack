import { describe, expect, it } from "bun:test";
import type { AuthService, AuthUser } from "@checkstack/backend-api";
import { createChatRequestHandler } from "./chat-handler";

const person = { type: "user", id: "sam", accessRules: ["*"] } satisfies AuthUser;

/** An empty body: a caller who is let in gets as far as "bad request". */
const ask = async (user: AuthUser | undefined) => {
  const handler = createChatRequestHandler({
    chatService: {} as never,
    auth: { authenticate: async () => user } as unknown as AuthService,
  });
  const response = await handler(
    new Request("http://localhost/api/ai/chat", { method: "POST", body: "{}" }),
  );
  return response.status;
};

describe("who may use the AI chat", () => {
  it("a signed-in person, never a connected app", async () => {
    expect(await ask(person)).toBe(400);
    expect(
      await ask({
        ...person,
        credential: {
          kind: "oauth-token",
          scopes: ["*"],
          grantedRules: ["*"],
          maxEffect: "destructive",
        },
      }),
    ).toBe(403);
    expect(await ask({ type: "service", pluginId: "x" })).toBe(403);
    expect(await ask(undefined)).toBe(401);
  });

  it("needs the permission to use the assistant, directly or by wildcard", async () => {
    expect(await ask({ ...person, accessRules: ["ai.chat.read"] })).toBe(400);
    expect(await ask({ ...person, accessRules: ["catalog.system.read"] })).toBe(403);
    expect(await ask({ ...person, accessRules: [] })).toBe(403);
  });
});
