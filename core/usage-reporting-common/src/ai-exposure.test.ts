import { describe, expect, it } from "bun:test";
import {
  extractAiToolPlaceholders,
  isAiExposureRequired,
  type AiProcedureExposure,
  type ProcedureMetadata,
} from "@checkstack/common";
import { usageReportingContract } from "./rpc-contract";

type ProcedureMap = Record<string, { "~orpc": { meta: ProcedureMetadata } }>;
const procedures: ProcedureMap = usageReportingContract;

const EXPECTED_EFFECTS: Record<string, "read" | "mutate" | "destructive"> = {
  "getStatus": "read",
  "previewReport": "read",
  "getLastReport": "read",
};
const EXPECTED_EXCLUDED: string[] = [
  "recordUiEvents",
  "recordClientErrors",
  "setLevel",
];

const exposableKeys = Object.keys(procedures).filter((key) =>
  isAiExposureRequired({ userType: procedures[key]["~orpc"].meta.userType }),
);

function aiOf(key: string): AiProcedureExposure | undefined {
  return procedures[key]["~orpc"].meta.ai;
}

describe("usage-reporting-common AI exposure", () => {
  it("every user-facing procedure declares ai exposure", () => {
    const missing = exposableKeys.filter((key) => aiOf(key) === undefined);
    expect(missing).toEqual([]);
  });

  for (const [key, effect] of Object.entries(EXPECTED_EFFECTS)) {
    it(`${key} is exposed with effect ${effect}`, () => {
      const ai = aiOf(key);
      expect(ai && "effect" in ai ? ai.effect : undefined).toBe(effect);
    });
  }

  it("the consent decision is never exposed to an agent", () => {
    const ai = aiOf("setLevel");
    expect(ai && "exclude" in ai ? ai.exclude : "").toContain("human decision");
  });

  it("only the documented procedures are excluded, each with a reason", () => {
    const excluded = exposableKeys.filter((key) => {
      const ai = aiOf(key);
      return ai !== undefined && "exclude" in ai;
    });
    expect(excluded.toSorted()).toEqual(EXPECTED_EXCLUDED.toSorted());
    for (const key of excluded) {
      const ai = aiOf(key);
      expect(ai && "exclude" in ai ? ai.exclude.length : 0).toBeGreaterThan(20);
    }
  });

  it("descriptions are calm prose with resolvable tool placeholders", () => {
    const known = new Set(
      exposableKeys.map((key) => {
        const ai = aiOf(key);
        return ai && "name" in ai && ai.name
          ? ai.name
          : `usage-reporting.${key}`;
      }),
    );
    for (const key of exposableKeys) {
      const ai = aiOf(key);
      if (!ai || !("effect" in ai)) continue;
      expect(ai.description.trim().length).toBeGreaterThan(0);
      expect(ai.description).not.toContain("Read-only");
      for (const ref of extractAiToolPlaceholders({ text: ai.description })) {
        // Placeholders into this plugin must name an exposed procedure.
        if (ref.startsWith("usage-reporting.")) expect(known.has(ref)).toBe(true);
      }
    }
  });

  it("no procedure uses coveredBy (no hand-authored tools in this plugin)", () => {
    const covered = exposableKeys.filter((key) => {
      const ai = aiOf(key);
      return ai !== undefined && "coveredBy" in ai;
    });
    expect(covered).toEqual([]);
  });
});
