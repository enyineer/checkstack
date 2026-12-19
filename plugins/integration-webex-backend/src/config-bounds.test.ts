import { describe, it, expect } from "bun:test";
import { WebexConnectionSchema } from "./provider";
import { webexPostMessageConfigSchema } from "./automations";

describe("webex config bounds", () => {
  it("bounds the connection token", () => {
    expect(WebexConnectionSchema.safeParse({ botToken: "t" }).success).toBe(true);
    expect(WebexConnectionSchema.safeParse({ botToken: "x".repeat(4097) }).success).toBe(false);
  });
  it("bounds the post message action", () => {
    const base = { connectionId: "c", roomId: "r", markdown: "hi" };
    expect(webexPostMessageConfigSchema.safeParse(base).success).toBe(true);
    expect(webexPostMessageConfigSchema.safeParse({ ...base, markdown: "" }).success).toBe(false);
    expect(webexPostMessageConfigSchema.safeParse({ ...base, markdown: "x".repeat(7440) }).success).toBe(false);
  });
});
