import { describe, expect, it } from "bun:test";
import { createVoiceConnectionUsage } from "./connection-usage";

describe("the AI connection of voice calls", () => {
  const usage = createVoiceConnectionUsage({ settings: { connectionId: async () => "c1" } });
  it("is reported as used, with the way to change it", async () => {
    const [use] = await usage.listUses({ connectionId: "c1" });
    expect(use?.href).toContain("/settings/voice");
  });
  it("says nothing about another connection", async () => {
    expect(await usage.listUses({ connectionId: "c2" })).toEqual([]);
  });
});
