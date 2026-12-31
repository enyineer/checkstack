import { describe, expect, it } from "bun:test";
import type { Logger } from "@checkstack/common";
import { Versioned } from "@checkstack/common";
import { z } from "zod";
import {
  isChannelConfigured,
  judgeDeliveries,
  loadDeliveryStates,
  type RecentAttempt,
} from "./channel-state";

const warnings: string[] = [];
const logger = {
  debug() {},
  info() {},
  warn: (message: string) => warnings.push(message),
  error() {},
} as unknown as Logger;

describe("isChannelConfigured", () => {
  const webhook = {
    config: new Versioned({ version: 1, schema: z.object({ timeoutSeconds: z.number().default(10) }) }),
  };
  it("does not count a field with a default as missing", () => {
    expect(isChannelConfigured({ strategy: webhook, stored: undefined })).toBe(true);
  });
  it("misses a needed field until it is saved", () => {
    const strategy = {
      config: new Versioned({ version: 1, schema: z.object({ token: z.string() }) }),
    };
    expect(isChannelConfigured({ strategy, stored: undefined })).toBe(false);
    expect(isChannelConfigured({ strategy, stored: { token: "t" } })).toBe(true);
  });
  it("lets the channel ask for more than its form does", () => {
    const strategy = {
      config: new Versioned({ version: 1, schema: z.object({ host: z.string().optional() }) }),
      isConfigured: ({ config }: { config: { host?: string } }) => config.host !== undefined,
    } as never;
    expect(isChannelConfigured({ strategy, stored: undefined })).toBe(false);
    expect(isChannelConfigured({ strategy, stored: { host: "h" } })).toBe(true);
  });
});

describe("judgeDeliveries", () => {
  const attempt = (id: string, errorMessage: string | null): RecentAttempt => ({
    strategyQualifiedId: id,
    status: errorMessage === null ? "success" : "failure",
    errorMessage,
  });
  it("works while one of the last deliveries arrived, else gives the newest reason", () => {
    const states = judgeDeliveries({
      attempts: [
        attempt("mail", "Wrong address"),
        attempt("mail", null),
        attempt("slack", "invalid_auth"),
        attempt("slack", "timeout"),
      ],
    });
    expect(states.get("mail")).toEqual({ state: "working" });
    expect(states.get("slack")).toEqual({ state: "failing", reason: "invalid_auth" });
    expect(states.get("teams")).toBeUndefined();
  });
  it("does not take a message that was not needed for one that arrived", () => {
    const notNeeded: RecentAttempt = {
      strategyQualifiedId: "phone",
      status: "success",
      errorMessage: "Not called",
    };
    expect(judgeDeliveries({ attempts: [notNeeded] }).size).toBe(0);
    expect(
      judgeDeliveries({ attempts: [notNeeded, attempt("phone", "busy")] }).get("phone"),
    ).toEqual({ state: "failing", reason: "busy" });
  });
});

describe("loadDeliveryStates", () => {
  it("answers nothing, and does not fail, when the log cannot be read", async () => {
    const states = await loadDeliveryStates({
      database: {} as never,
      logger,
      strategyIds: ["mail"],
      now: new Date(),
    });
    expect(states.size).toBe(0);
    expect(warnings).toHaveLength(1);
  });
});
