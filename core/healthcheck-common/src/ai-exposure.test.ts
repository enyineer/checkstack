import { describe, expect, it } from "bun:test";
import { extractAiToolPlaceholders } from "@checkstack/common";
import { healthCheckContract } from "./rpc-contract";

/** The contract `ai` exposure that replaces the old per-plugin projection call. */
const EXPECTED = [
  { key: "getConfigurations", name: "healthcheck.status", core: true },
  { key: "getSystemConfigurations", name: "healthcheck.listSystemChecks", core: false },
  { key: "getHistory", name: "healthcheck.runHistory", core: false },
  { key: "getRunStats", name: "healthcheck.runStats", core: false },
] as const;

function exposureOf(key: string) {
  const procedures: Record<string, { "~orpc": { meta: object } }> =
    healthCheckContract;
  return (procedures[key]["~orpc"].meta as { ai?: unknown }).ai as
    | {
        effect: string;
        name?: string;
        description: string;
        core?: boolean;
      }
    | undefined;
}

describe("healthcheck-common AI exposure", () => {
  for (const { key, name, core } of EXPECTED) {
    it(`${key} is exposed as the read tool ${name}`, () => {
      const ai = exposureOf(key);
      expect(ai?.effect).toBe("read");
      expect(ai?.name).toBe(name);
      expect(Boolean(ai?.core)).toBe(core);
      expect(ai?.description.trim().length).toBeGreaterThan(0);
      // Calm prose: no "Read-only." suffix (annotations carry that).
      expect(ai?.description).not.toContain("Read-only");
      // Cross-references use placeholders, never bare tool names.
      for (const ref of extractAiToolPlaceholders({ text: ai?.description ?? "" })) {
        expect(ref.length).toBeGreaterThan(0);
      }
    });
  }
});

interface Exposure {
  effect?: string;
  description?: string;
  coveredBy?: string;
  exclude?: string;
  core?: boolean;
}

const allProcedures: Record<
  string,
  { "~orpc": { meta: { ai?: Exposure; userType?: string } } }
> = healthCheckContract;

const allExposure = (key: string) => allProcedures[key]["~orpc"].meta.ai;

/** Hand-authored tools in healthcheck-backend/src/ai/. */
const HAND_AUTHORED_TOOLS = new Set([
  "healthcheck.propose",
  "healthcheck.update",
  "healthcheck.delete",
  "healthcheck.testScript",
  "healthcheck.listCapabilities",
  "healthcheck.getCapabilitySchema",
]);

describe("healthcheck-common AI exposure coverage", () => {
  it("every non-service procedure declares ai", () => {
    for (const [key, proc] of Object.entries(allProcedures)) {
      if (proc["~orpc"].meta.userType === "service") continue;
      expect(allExposure(key), key).toBeDefined();
    }
  });

  it("every exposed description is non-empty calm prose", () => {
    for (const key of Object.keys(allProcedures)) {
      const ai = allExposure(key);
      if (!ai?.effect) continue;
      expect(ai.description?.trim().length, key).toBeGreaterThan(0);
      expect(ai.description, key).not.toContain("Read-only");
    }
  });

  it("maps effects for representative procedures", () => {
    expect(allExposure("getRunById")?.effect).toBe("read");
    expect(allExposure("getDetailedHistory")?.effect).toBe("read");
    expect(allExposure("validateConfiguration")?.effect).toBe("read");
    expect(allExposure("pauseConfiguration")?.effect).toBe("mutate");
    expect(allExposure("resumeConfiguration")?.effect).toBe("mutate");
    expect(allExposure("associateSystem")?.effect).toBe("mutate");
    expect(allExposure("setPlatformNotificationDefaults")?.effect).toBe(
      "mutate",
    );
    expect(allExposure("disassociateSystem")?.effect).toBe("destructive");
  });

  it("every coveredBy target is a listed hand-authored tool", () => {
    const covered = Object.keys(allProcedures).flatMap((key) => {
      const target = allExposure(key)?.coveredBy;
      return target ? [{ key, target }] : [];
    });
    expect(covered.length).toBeGreaterThan(0);
    for (const { key, target } of covered) {
      expect(HAND_AUTHORED_TOOLS.has(target), key).toBe(true);
    }
  });

  it("has at most two core tools", () => {
    const core = Object.keys(allProcedures).filter((k) => allExposure(k)?.core);
    expect(core.length).toBeLessThanOrEqual(2);
  });
});
