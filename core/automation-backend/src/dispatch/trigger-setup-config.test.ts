/**
 * A setup-backed trigger's stored per-automation config is PARSED with the
 * trigger's versioned config schema before `setup` sees it (it used to be
 * handed over unchecked, typed `never`).
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { Versioned } from "@checkstack/backend-api";

import { parseTriggerSetupConfig } from "./trigger-subscriber";

const config = new Versioned({
  version: 1,
  schema: z.object({
    intervalSeconds: z.number().int().min(1).max(3600).default(60).describe("Interval"),
  }),
});

describe("parseTriggerSetupConfig", () => {
  it("parses the stored config, filling defaults", async () => {
    expect(
      await parseTriggerSetupConfig({ trigger: { config }, rawConfig: {} }),
    ).toEqual({ ok: true, config: { intervalSeconds: 60 } });
    expect(
      await parseTriggerSetupConfig({
        trigger: { config },
        rawConfig: { intervalSeconds: 5 },
      }),
    ).toEqual({ ok: true, config: { intervalSeconds: 5 } });
  });

  it("treats a missing stored config as empty", async () => {
    expect(
      await parseTriggerSetupConfig({ trigger: { config }, rawConfig: undefined }),
    ).toEqual({ ok: true, config: { intervalSeconds: 60 } });
  });

  it("rejects a config of the wrong shape with a reason", async () => {
    const result = await parseTriggerSetupConfig({
      trigger: { config },
      rawConfig: { intervalSeconds: "often" },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain("its config is invalid");
  });

  it("hands a trigger without a config schema `undefined`", async () => {
    expect(
      await parseTriggerSetupConfig({ trigger: {}, rawConfig: { x: 1 } }),
    ).toEqual({ ok: true, config: undefined });
  });
});
