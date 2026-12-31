import { describe, expect, test } from "bun:test";
import {
  evaluateGate,
  resolveProcedureGate,
  NO_TEAM_GRANTS,
} from "@checkstack/common";
import { triageAccess } from "./access";
import { triageContract } from "./rpc-contract";

interface Meta {
  userType?: string;
  access?: Array<{ id: string; level: string }>;
  instanceAccess?: { by: string; action?: string; type?: string };
}

function metaFor(procName: keyof typeof triageContract): Meta {
  const proc = triageContract[procName] as unknown as Record<string, unknown>;
  return ((proc["~orpc"] as { meta?: Meta }).meta ?? {}) as Meta;
}

describe("triage contract access", () => {
  test("getIssues and getIssueCount are public and need the issues read rule", () => {
    for (const procName of ["getIssues", "getIssueCount"] as const) {
      const meta = metaFor(procName);
      // An anonymous visitor passes only when the Anonymous role holds the rule.
      expect(meta.userType).toBe("public");
      expect(meta.access?.map((rule) => rule.id)).toEqual([
        triageAccess.issues.id,
      ]);
      // A team member with a grant on a system satisfies the rule through it
      // (no global rule needed), and only sees the systems it may read.
      expect(meta.instanceAccess).toMatchObject({
        by: "parentRecord",
        type: "catalog.system",
        action: "read",
        key: "systemStatuses",
      });
    }
  });

  test("the frontend gate of the issue reads admits a team grant on any system", () => {
    // The system page header, Home's queue, the Systems list and the badge
    // gate on this (never on the global rule alone): a team member with a
    // grant on a system reads the same status everyone else does.
    for (const procName of ["getIssues", "getIssueCount"] as const) {
      const gate = resolveProcedureGate({ procedure: triageContract[procName] });
      if (gate.kind === "noRule") throw new Error(`${procName} must declare an access rule`);
      expect(gate.kind).toBe("recordScoped");
      expect(gate.objectType).toBe("catalog.system");
      expect(gate.action).toBe("read");
      const principal = {
        isAuthenticated: true,
        accessRules: [],
        isInAnyTeam: true,
        managesAnyTeam: false,
        teamGrants: NO_TEAM_GRANTS,
      };
      expect(
        evaluateGate({ gate: { procedure: triageContract[procName] }, principal }),
      ).toBe(false);
      expect(
        evaluateGate({
          gate: { procedure: triageContract[procName] },
          principal: { ...principal, accessRules: ["triage.issues.read"] },
        }),
      ).toBe(true);
    }
  });

  test("everything personal stays signed-in only", () => {
    for (const procName of [
      "getMyTasks",
      "snoozeSystem",
      "unsnoozeSystem",
      "getHomePreferences",
      "setHomePreferences",
      "acknowledgeSystem",
      "unacknowledgeSystem",
    ] as const) {
      expect(metaFor(procName).userType).toBe("user");
    }
    expect(metaFor("getWall").userType).toBe("authenticated");
  });

  test("acknowledge is an operate rule with read on the system", () => {
    expect(triageAccess.acknowledge.level).toBe("operate");
    expect(triageAccess.acknowledge.id).toBe("issues.operate");
    for (const procName of ["acknowledgeSystem", "unacknowledgeSystem"] as const) {
      const meta = metaFor(procName);
      expect(meta.access?.map((rule) => rule.id)).toEqual([
        triageAccess.acknowledge.id,
      ]);
      expect(meta.instanceAccess).toMatchObject({
        by: "parent",
        type: "catalog.system",
        action: "read",
      });
    }
  });

  test("snooze is personal state and stays on the read rule", () => {
    for (const procName of ["snoozeSystem", "unsnoozeSystem"] as const) {
      expect(metaFor(procName).access?.map((rule) => rule.id)).toEqual([
        triageAccess.issues.id,
      ]);
    }
  });
});
