import { describe, expect, it } from "bun:test";
import { resolveTwilioConfig, webhookUrl } from "./config";
import { TEST_CONFIG } from "./test-support/twilio-client";

describe("Twilio config", () => {
  it("accepts a complete config and applies the ring timeout default", () => {
    const { ringTimeoutSeconds: _ignored, ...input } = TEST_CONFIG;
    const result = resolveTwilioConfig({ input });
    expect(result.ok && result.config.ringTimeoutSeconds).toBe(30);
  });

  it("refuses a malformed SID, number or non-https address, naming the field but never the value", () => {
    for (const patch of [
      { accountSid: "AC123" },
      { fromNumber: "0155 1234" },
      { publicBaseUrl: "http://cs.example" },
      { authToken: "short" },
    ]) {
      const result = resolveTwilioConfig({
        input: { ...TEST_CONFIG, ...patch },
      });
      expect(result.ok).toBe(false);
      if (!result.ok)
        for (const value of Object.values(patch))
          expect(result.message).not.toContain(value);
    }
  });

  it("wants an API key SID and secret together", () => {
    const result = resolveTwilioConfig({
      input: { ...TEST_CONFIG, apiKeySid: `SK${"c".repeat(32)}` },
    });
    expect(result.ok).toBe(false);
  });

  it("builds webhook URLs on the public base without doubling slashes", () => {
    expect(
      webhookUrl({
        config: { publicBaseUrl: "https://cs.example/" },
        hooksPath: "/api/voice-twilio/hooks",
        path: "gather",
        query: { callId: "c1", turn: "2", step: "a b" },
      }),
    ).toBe(
      "https://cs.example/api/voice-twilio/hooks/gather?callId=c1&turn=2&step=a+b",
    );
  });
});
