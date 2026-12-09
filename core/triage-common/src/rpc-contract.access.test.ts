import { describe, expect, test } from "bun:test";
import { triageAccess } from "./access";
import { triageContract } from "./rpc-contract";

interface Meta {
  userType?: string;
  access?: Array<{ id: string; level: string }>;
  instanceAccess?: { parentScope?: { action?: string; resourceType?: string } };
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
      expect(meta.instanceAccess?.parentScope).toMatchObject({
        resourceType: "catalog.system",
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
