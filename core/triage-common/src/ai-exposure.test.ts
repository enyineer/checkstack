import { describe, expect, it } from "bun:test";
import {
  extractAiToolPlaceholders,
  isAiExposureRequired,
  type AiProcedureExposure,
  type ProcedureMetadata,
} from "@checkstack/common";
import { SYSTEM_ISSUES_TOOL_NAME, triageContract } from "./rpc-contract";
import { TRIAGE_SYSTEM_RESOURCE_TYPE } from "./access";

type ProcedureMap = Record<string, { "~orpc": { meta: ProcedureMetadata } }>;
const procedures: ProcedureMap = triageContract;

const EXPECTED_EFFECTS: Record<string, "read" | "mutate" | "destructive"> = {
  getIssues: "read",
  acknowledgeSystem: "mutate",
  unacknowledgeSystem: "mutate",
  snoozeSystem: "mutate",
  unsnoozeSystem: "mutate",
  getMyTasks: "read",
  getHomePreferences: "read",
  setHomePreferences: "mutate",
  listWallLinks: "read",
  searchWallLinkSystems: "read",
  revokeWallLink: "destructive",
};

const exposableKeys = Object.keys(procedures).filter((key) =>
  isAiExposureRequired({ userType: procedures[key]["~orpc"].meta.userType }),
);

function aiOf(key: string): AiProcedureExposure | undefined {
  return procedures[key]["~orpc"].meta.ai;
}

describe("triage-common AI exposure", () => {
  it("every user-facing procedure declares ai exposure", () => {
    expect(exposableKeys.filter((key) => aiOf(key) === undefined)).toEqual([]);
  });

  for (const [key, effect] of Object.entries(EXPECTED_EFFECTS)) {
    it(`${key} is exposed with effect ${effect}`, () => {
      const ai = aiOf(key);
      expect(ai && "effect" in ai ? ai.effect : undefined).toBe(effect);
    });
  }

  it("getIssues keeps the system.issues tool name, is core and projects its result", () => {
    const ai = aiOf("getIssues");
    expect(ai && "effect" in ai ? ai.name : undefined).toBe(
      SYSTEM_ISSUES_TOOL_NAME,
    );
    expect(ai && "effect" in ai ? ai.core : undefined).toBe(true);
    expect(
      ai && "effect" in ai ? typeof ai.projectResult : undefined,
    ).toBe("function");
  });

  it("getIssueCount is deliberately excluded (the badge counter)", () => {
    const ai = aiOf("getIssueCount");
    expect(ai && "exclude" in ai ? ai.exclude : undefined).toContain(
      SYSTEM_ISSUES_TOOL_NAME,
    );
  });

  it("descriptions only reference known tools", () => {
    const known = new Set([
      SYSTEM_ISSUES_TOOL_NAME,
      ...exposableKeys.map((key) => `triage.${key}`),
    ]);
    for (const key of exposableKeys) {
      const ai = aiOf(key);
      if (!ai || !("effect" in ai)) continue;
      expect(ai.description.trim().length).toBeGreaterThan(0);
      for (const ref of extractAiToolPlaceholders({ text: ai.description })) {
        if (ref.startsWith("triage.") || ref === SYSTEM_ISSUES_TOOL_NAME) {
          expect(known.has(ref)).toBe(true);
        }
      }
    }
  });

  it("acknowledge is gated on READ of the system plus the operate rule (PLAN.md M9)", () => {
    for (const key of ["acknowledgeSystem", "unacknowledgeSystem"]) {
      const meta = procedures[key]["~orpc"].meta;
      expect(meta.instanceAccess).toEqual({
        by: "parent",
        type: TRIAGE_SYSTEM_RESOURCE_TYPE,
        action: "read",
        idParam: "systemId",
      });
    }
  });

  it("an agent can never mint a wall link, and the anonymous reads are excluded", () => {
    for (const key of ["createWallLink", "getWallLinkSnapshot", "getWall"]) {
      const ai = aiOf(key);
      expect(ai && "exclude" in ai ? ai.exclude.length : 0).toBeGreaterThan(20);
    }
  });

  it("handler-enforced reads carry an accessNote", () => {
    for (const key of [
      "getIssues",
      "getIssueCount",
      "getMyTasks",
      "getWall",
      "createWallLink",
      "getWallLinkSnapshot",
    ]) {
      expect(
        procedures[key]["~orpc"].meta.accessNote?.summary.length,
      ).toBeGreaterThan(20);
    }
  });
});
