import { describe, expect, it } from "bun:test";
import { removalNotices, sendRemovalNotices } from "./removal-notices";
import type { RemovalResult } from "./service";

const result: RemovalResult = {
  scheduleIds: ["s1", "s2"],
  policyIds: ["p1", "p2"],
  rotations: [
    { scheduleId: "s1", scheduleName: "Primary", layerName: "Days", empty: false },
    { scheduleId: "s1", scheduleName: "Primary", layerName: "Nights", empty: true },
    { scheduleId: "s2", scheduleName: "Backup", layerName: "All", empty: false },
  ],
  policies: [
    { policyId: "p1", policyName: "Payments", emptySteps: [2, 3] },
    { policyId: "p2", policyName: "Web", emptySteps: [] },
  ],
};

describe("messages about a deleted person or team", () => {
  it("say which schedule changed and which rotation has nobody left", () => {
    const [primary, backup, payments, web] = removalNotices({ result, removed: "person" });
    expect(primary?.title).toBe("An on-call rotation has nobody left");
    expect(primary?.body).toContain('Nobody is left in "Nights"');
    expect(primary?.body).toContain("Whoever is on call now keeps the shift");
    expect(backup?.title).toBe("An on-call rotation changed");
    expect(payments?.title).toBe("An escalation step alerts nobody");
    expect(payments?.body).toContain("skipped: 2, 3.");
    expect(web?.title).toBe("An escalation policy changed");
  });

  it("do not talk about a running shift when nobody is left at all", () => {
    const [only] = removalNotices({
      result: { ...result, policies: [], rotations: [result.rotations[1]!] },
      removed: "person",
    });
    expect(only?.body).not.toContain("keeps the shift");
    expect(only?.body).toContain("covers nothing");
  });

  it("go to the owning team, else to everybody who may manage it", async () => {
    const sent: Array<{ userIds: string[]; idempotencyKey: string }> = [];
    await sendRemovalNotices({
      result: { ...result, rotations: result.rotations.slice(0, 1) },
      removed: "team",
      removedId: "gone",
      ownerTeam: async ({ id }) => (id === "s1" ? "t1" : undefined),
      teamMembers: async () => ["ann", "gone"],
      usersWithRule: async ({ accessRule }) => [accessRule],
      notifyUsers: async (args) => {
        sent.push(args);
      },
    });
    expect(sent.map((s) => [s.userIds, s.idempotencyKey])).toEqual([
      [["ann"], "oncall.removed:gone:s1"],
      [["oncall.policy.manage"], "oncall.removed:gone:p1"],
      [["oncall.policy.manage"], "oncall.removed:gone:p2"],
    ]);
  });
});
