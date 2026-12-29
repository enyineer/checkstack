import { describe, it, expect } from "bun:test";
import { teamsProvider, TeamsConnectionSchema } from "./provider";
import { createTeamsActions, teamsMessageArtifactType, teamsPostMessageConfigSchema } from "./automations";

describe("teams config bounds", () => {
  it("bounds the workflow URL", () => {
    expect(TeamsConnectionSchema.safeParse({ webhookUrl: "https://example.com/hook" }).success).toBe(true);
    expect(TeamsConnectionSchema.safeParse({ webhookUrl: "x".repeat(4097) }).success).toBe(false);
  });
  it("bounds the post message action", () => {
    const base = { connectionId: "c", body: "hi" };
    expect(teamsPostMessageConfigSchema.safeParse(base).success).toBe(true);
    expect(teamsPostMessageConfigSchema.safeParse({ ...base, body: "x".repeat(28_001) }).success).toBe(false);
    expect(teamsPostMessageConfigSchema.safeParse({ ...base, title: "x".repeat(513) }).success).toBe(false);
  });
});

describe("what earlier versions stored", () => {
  it("loads a connection made with an app registration, without a workflow URL", async () => {
    const config = await teamsProvider.config.parse({
      version: 1,
      data: { tenantId: "contoso.onmicrosoft.com", clientId: "c", clientSecret: "s" },
    });
    expect(config).toEqual({ webhookUrl: "" });
  });
  it("loads a step that names a team and a channel", async () => {
    const config = await createTeamsActions()[0]!.config.parseStoredAssumingV1({
      rawData: { connectionId: "c", teamId: "team", channelId: "channel", title: "T", body: "hi" },
    });
    expect(config).toEqual({ connectionId: "c", title: "T", body: "hi" });
  });
  it("loads the artifact of a message", async () => {
    const data = await teamsMessageArtifactType.schema.parse({
      version: 1,
      data: { messageId: "m", teamId: "team", channelId: "channel" },
    });
    expect(data).toEqual({ connectionId: null, sentAt: null });
  });
});
