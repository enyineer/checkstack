import { describe, expect, it } from "bun:test";
import {
  extractAiToolPlaceholders,
  isAiExposureRequired,
  type ProcedureMetadata,
} from "@checkstack/common";
import { sloContract } from "./rpc-contract";

const PLUGIN_ID = "slo";

const procedures = sloContract as unknown as Record<
  string,
  { "~orpc": { meta: ProcedureMetadata } }
>;

function metaOf(key: string): ProcedureMetadata {
  return procedures[key]["~orpc"].meta;
}

function exposed(key: string) {
  const ai = metaOf(key).ai;
  if (!ai || !("effect" in ai)) throw new Error(`${key} is not exposed`);
  return ai;
}

describe("slo-common AI exposure", () => {
  it("every user-facing procedure declares ai", () => {
    const missing = Object.keys(procedures).filter((key) => {
      const meta = metaOf(key);
      return isAiExposureRequired({ userType: meta.userType }) && !meta.ai;
    });
    expect(missing).toEqual([]);
  });

  it("descriptions are calm prose with resolvable same-plugin placeholders", () => {
    const known = new Set<string>();
    for (const key of Object.keys(procedures)) {
      const ai = metaOf(key).ai;
      if (ai && "effect" in ai) known.add(ai.name ?? `${PLUGIN_ID}.${key}`);
    }
    for (const key of Object.keys(procedures)) {
      const ai = metaOf(key).ai;
      if (!ai || !("effect" in ai)) continue;
      expect(ai.description.trim().length).toBeGreaterThan(0);
      expect(ai.description).not.toContain("Read-only");
      for (const ref of extractAiToolPlaceholders({ text: ai.description })) {
        if (ref.startsWith(`${PLUGIN_ID}.`)) {
          expect(
            known.has(ref) || ref.slice(PLUGIN_ID.length + 1) in procedures,
          ).toBe(true);
        }
      }
    }
  });

  it("keeps the established tool name and core flag", () => {
    expect(exposed("listObjectives").name).toBe("slo.listObjectives");
    expect(exposed("listObjectives").core).toBe(true);
  });

  it("exposes management and the history reads", () => {
    expect(exposed("createObjective").effect).toBe("mutate");
    expect(exposed("updateObjective").effect).toBe("mutate");
    expect(exposed("deleteObjective").effect).toBe("destructive");
    expect(exposed("getDowntimeEvents").effect).toBe("read");
    expect(exposed("getDailySnapshots").effect).toBe("read");
  });

  it("excludes nothing", () => {
    const excluded = Object.keys(procedures).filter((key) => {
      const ai = metaOf(key).ai;
      return ai && "exclude" in ai;
    });
    expect(excluded).toEqual([]);
  });
});
