import { describe, expect, it } from "bun:test";
import { createChatConnectionResolver } from "./connection-resolver";

const config = { baseUrl: "https://llm.example.com/v1", apiKey: "k", defaultModel: "m" };
const resolverFor = (providerId: string) =>
  createChatConnectionResolver({
    getConnection: async () => ({ providerId, name: "Main", config }),
  });

describe("model connection resolver", () => {
  it("resolves a connection of the AI provider", async () => {
    const resolved = await resolverFor("ai.openai-compatible").resolve({ connectionId: "c" });
    expect(resolved).toMatchObject({ defaultModel: "m" });
    const described = await resolverFor("ai.openai-compatible").describe({ connectionId: "c" });
    expect(described).toEqual({ name: "Main" });
  });

  it("does not use another integration's credentials", async () => {
    const resolver = resolverFor("integration-jira.jira");
    expect(await resolver.resolve({ connectionId: "c" })).toBeUndefined();
    expect(await resolver.describe({ connectionId: "c" })).toBeUndefined();
  });
});
