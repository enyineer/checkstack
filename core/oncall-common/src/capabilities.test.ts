import { describe, expect, test } from "bun:test";
import { catalogCapabilities } from "@checkstack/catalog-common";
import {
  flattenAccessRules,
  presetForLevel,
  validateCapabilityRegistry,
} from "@checkstack/common";
import { oncallAccess } from "./access";
import { oncallCapabilities } from "./capabilities";
import { oncallContract } from "./rpc-contract";

const all = [
  ...Object.values(catalogCapabilities),
  ...Object.values(oncallCapabilities),
];

describe("on-call capabilities", () => {
  test("the registry validates with no issues", () => {
    expect(validateCapabilityRegistry({ capabilities: all })).toEqual([]);
  });

  test("every access rule is claimed by exactly one capability", () => {
    const claimed = Object.values(oncallCapabilities).flatMap((c) => c.ruleIds);
    const declared = flattenAccessRules(oncallAccess).map(
      (rule) => rule.qualifiedId,
    );
    expect([...claimed].toSorted()).toEqual([...declared].toSorted());
  });

  test("nothing is public-safe: a roster of people is internal", () => {
    expect(
      Object.values(oncallCapabilities).filter((c) => c.publicSafe),
    ).toEqual([]);
  });

  test("viewing is in the viewer preset, building is not", () => {
    const viewer = presetForLevel({ registry: all, level: "view" });
    expect(viewer.capabilityIds).toContain("oncall.view");
    expect(viewer.capabilityIds).not.toContain("oncall.manage");
    const editor = presetForLevel({ registry: all, level: "edit" });
    expect(editor.capabilityIds).toContain("oncall.manage");
  });
});

describe("on-call contract", () => {
  test("every write procedure is guarded by a manage rule", () => {
    const writes = [
      "createSchedule",
      "updateSchedule",
      "deleteSchedule",
      "addOverride",
      "removeOverride",
      "setSystemAttachment",
      "removeSystemAttachment",
      "setGroupAttachment",
      "removeGroupAttachment",
      "setTeamAttachment",
      "removeTeamAttachment",
      "createPolicy",
      "updatePolicy",
      "deletePolicy",
    ] as const;
    for (const name of writes) {
      const meta = oncallContract[name]["~orpc"].meta as {
        access: Array<{ level: string }>;
      };
      expect(meta.access.map((rule) => rule.level)).toEqual(["manage"]);
    }
  });

  test("every read procedure is guarded by a read rule", () => {
    const reads = [
      "listSchedules",
      "getSchedule",
      "listShifts",
      "myShifts",
      "whoIsOnCallForSchedules",
      "whoIsOnCallForSystem",
      "whoIsOnCallForGroup",
      "whoIsOnCallForGroups",
      "whoIsOnCallForTeam",
      "listAttachmentsForSchedule",
      "listPolicies",
      "getPolicy",
    ] as const;
    for (const name of reads) {
      const meta = oncallContract[name]["~orpc"].meta as {
        access: Array<{ level: string }>;
      };
      expect(meta.access.map((rule) => rule.level)).toEqual(["read"]);
    }
  });
});
