import { describe, expect, it } from "bun:test";
import {
  extractAiToolPlaceholders,
  isAiExposureRequired,
  type AiProcedureExposure,
  type ProcedureMetadata,
} from "@checkstack/common";
import { navigationContract } from "./rpc-contract";
import { navigationAccess } from "./access";

const FINDABILITY_ADMIN = [
  "getFindabilitySettings",
  "setFindabilitySettings",
  "getFindabilityReport",
  "clearFindabilityData",
];

type ProcedureMap = Record<string, { "~orpc": { meta: ProcedureMetadata } }>;
const procedures: ProcedureMap = navigationContract;

const EXPECTED_EFFECTS: Record<string, "read" | "mutate" | "destructive"> = {
  listStarred: "read",
  star: "mutate",
  unstar: "mutate",
  reorderStarred: "mutate",
  listRecent: "read",
  getPreferences: "read",
  setPreferences: "mutate",
  getFindabilitySettings: "read",
  setFindabilitySettings: "mutate",
  getFindabilityReport: "read",
  clearFindabilityData: "destructive",
};
const EXPECTED_EXCLUDED: string[] = [
  "recordVisit",
  "getFindabilityStatus",
  "recordFindability",
];

const exposableKeys = Object.keys(procedures).filter((key) =>
  isAiExposureRequired({ userType: procedures[key]["~orpc"].meta.userType }),
);

function aiOf(key: string): AiProcedureExposure | undefined {
  return procedures[key]["~orpc"].meta.ai;
}

describe("navigation-common AI exposure", () => {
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
        return ai && "name" in ai && ai.name ? ai.name : `navigation.${key}`;
      }),
    );
    for (const key of exposableKeys) {
      const ai = aiOf(key);
      if (!ai || !("effect" in ai)) continue;
      expect(ai.description.trim().length).toBeGreaterThan(0);
      expect(ai.description).not.toContain("Read-only");
      for (const ref of extractAiToolPlaceholders({ text: ai.description })) {
        if (ref.startsWith("navigation.")) expect(known.has(ref)).toBe(true);
      }
    }
  });

  it("every personal procedure is session-user state (no access rule, no instanceAccess)", () => {
    for (const key of Object.keys(procedures)) {
      if (FINDABILITY_ADMIN.includes(key)) continue;
      const meta = procedures[key]["~orpc"].meta;
      expect(meta.userType).toBe("user");
      expect(meta.access).toEqual([]);
      expect(meta.instanceAccess).toBeUndefined();
    }
  });

  it("findability admin procedures require the findability rule and are global", () => {
    for (const key of FINDABILITY_ADMIN) {
      const meta = procedures[key]["~orpc"].meta;
      expect(meta.userType).toBe("user");
      expect(meta.access).toEqual([navigationAccess.findability]);
      expect(meta.instanceAccess).toEqual({ global: true });
    }
  });
});
