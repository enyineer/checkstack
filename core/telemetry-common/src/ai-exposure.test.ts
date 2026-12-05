import { describe, expect, it } from "bun:test";
import { extractAiToolPlaceholders } from "@checkstack/common";
import { telemetryContract } from "./rpc-contract";

function exposureOf(key: string) {
  const procedures: Record<string, { "~orpc": { meta: object } }> = telemetryContract;
  return (procedures[key]["~orpc"].meta as { ai?: unknown }).ai as
    | {
        effect?: string;
        name?: string;
        description?: string;
        exclude?: string;
      }
    | undefined;
}

describe("telemetry-common AI exposure completeness", () => {
  const keys = Object.keys(telemetryContract);
  const EXCLUDED: string[] = ["rotateWebhookSecret", "rotatePushToken"];
  const EFFECTS: Record<string, string> = { createSource: "mutate", deleteSource: "destructive", listSources: "read", testSourceConfig: "read", testExistingSource: "read" };

  it("declares ai on every procedure", () => {
    for (const key of keys) {
      expect(exposureOf(key), key).toBeDefined();
    }
  });

  it("only excludes credential-minting procedures, with a reason", () => {
    const excluded = keys.filter((k) => exposureOf(k)?.exclude !== undefined);
    expect(excluded.sort()).toEqual([...EXCLUDED].sort());
    for (const key of excluded) {
      expect((exposureOf(key)?.exclude ?? "").length).toBeGreaterThan(20);
    }
  });

  it("gives every exposed tool a calm description and unique name", () => {
    const names = new Set<string>();
    for (const key of keys) {
      const ai = exposureOf(key);
      if (!ai?.description) continue;
      expect(ai.description).not.toContain("Read-only");
      expect(ai.description).not.toMatch(/[A-Z]{5,}/);
      extractAiToolPlaceholders({ text: ai.description });
      const name = ai.name ?? `telemetry.${key}`;
      expect(names.has(name), name).toBe(false);
      names.add(name);
    }
  });

  it("sets the expected effect on representative procedures", () => {
    for (const [key, effect] of Object.entries(EFFECTS)) {
      expect(exposureOf(key)?.effect, key).toBe(effect);
    }
  });
});
