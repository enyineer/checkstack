import { describe, expect, it } from "bun:test";
import type { AdvisoryLockService } from "@checkstack/backend-api";
import {
  createWebhookSubscriptionStep,
  SUBSCRIPTION_CONVERSION_LOCK_KEY,
} from "./webhook-subscription-step";

function harness({
  conversionError,
  upgradeError,
}: { conversionError?: Error; upgradeError?: Error } = {}) {
  const calls: string[] = [];
  const advisoryLock: Pick<AdvisoryLockService, "withXactLock"> = {
    withXactLock: async ({ key, fn }) => {
      calls.push(`lock ${key}`);
      try {
        return await fn();
      } finally {
        calls.push("unlock");
      }
    },
  };
  const run = createWebhookSubscriptionStep({
    advisoryLock,
    convertSubscriptions: async () => {
      calls.push("convert");
      if (conversionError) throw conversionError;
    },
    upgradeDefinitions: async () => {
      calls.push("upgrade definitions");
      if (upgradeError) throw upgradeError;
    },
    scheduleSecretBackfill: () => void calls.push("schedule backfill"),
  });
  return { calls, run };
}

const conversion = [`lock ${SUBSCRIPTION_CONVERSION_LOCK_KEY}`, "convert", "unlock"];

describe("createWebhookSubscriptionStep", () => {
  it("only converts on the first attempt, the later start steps do the rest", async () => {
    const { calls, run } = harness();
    await run({ isRetry: false });
    expect(calls).toEqual(conversion);
  });

  it("upgrades the definitions and moves the secrets after a retry", async () => {
    const { calls, run } = harness();
    await run({ isRetry: true });
    expect(calls).toEqual([...conversion, "upgrade definitions", "schedule backfill"]);
  });

  it("does the same when a retry converted only some, and still asks for another attempt", async () => {
    const { calls, run } = harness({ conversionError: new Error("one could not be stored") });
    await expect(run({ isRetry: true })).rejects.toThrow("one could not be stored");
    expect(calls).toEqual([...conversion, "upgrade definitions", "schedule backfill"]);
  });

  it("moves the secrets when the definition upgrade fails, and asks for another attempt", async () => {
    const { calls, run } = harness({ upgradeError: new Error("connection timeout") });
    await expect(run({ isRetry: true })).rejects.toThrow("connection timeout");
    expect(calls).toEqual([...conversion, "upgrade definitions", "schedule backfill"]);
  });

  it("reports a failed first attempt", async () => {
    const { calls, run } = harness({ conversionError: new Error("connection timeout") });
    await expect(run({ isRetry: false })).rejects.toThrow("connection timeout");
    expect(calls).toEqual(conversion);
  });
});
