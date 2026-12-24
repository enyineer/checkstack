import { isRuleGranted } from "@checkstack/common";
import { describe, expect, test } from "bun:test";
import {
  SLO_DIGEST_RESOURCE,
  sloAccess,
  sloDigestAlertType,
  sloDigestTarget,
} from "@checkstack/slo-common";
import {
  buildSloDigestNotification,
  createSloDigestAccessResolver,
  deliverSloDigest,
  type SloDigestAuthClient,
} from "./digest-notification";
import type { WeeklyDigestPayload } from "./weekly-digest";

const digest: WeeklyDigestPayload = {
  totalObjectives: 5,
  breachingCount: 1,
  atRiskCount: 2,
  healthyCount: 2,
  topPerformers: [
    { systemName: "sys-a", availability: 99.987, streakDays: 12 },
    { systemName: "sys-b", availability: 99.9, streakDays: 0 },
  ],
  worstPerformers: [{ systemName: "sys-c", availability: 98.5, budgetRemainingPercent: 0 }],
};

const names = new Map([
  ["sys-a", "Payments API"],
  ["sys-c", "Checkout"],
]);

describe("buildSloDigestNotification", () => {
  test("states the healthy / at-risk / breaching counts", () => {
    const n = buildSloDigestNotification({ digest, systemNames: names });
    expect(n.body).toContain("Of 5 SLOs, 2 are on target, 2 at risk and 1 missed.");
    expect(n.fields).toEqual([
      { name: "On target", value: "2", inline: true },
      { name: "At risk", value: "2", inline: true },
      { name: "Missed", value: "1", inline: true },
    ]);
  });

  test("lists best and worst performers by system name, never by a raw id", () => {
    const n = buildSloDigestNotification({ digest, systemNames: names });
    expect(n.body).toContain("**Best performers**");
    expect(n.body).toContain("- Payments API: up 99.98%, 12 days on target");
    // No name known: a plain phrase; no streak: no streak suffix.
    expect(n.body).toContain("- A deleted system: up 99.9%\n");
    expect(n.body).not.toContain("sys-");
    expect(n.body).toContain("**Least downtime left**");
    expect(n.body).toContain("- Checkout: 0% of the allowed downtime left, up 98.5%");
  });

  test("a breaching week is a warning with the count in the title, never critical", () => {
    const bad = buildSloDigestNotification({ digest, systemNames: names });
    expect(bad.title).toBe("Weekly SLO digest: 1 missed");
    expect(bad.importance).toBe("warning");
    const good = buildSloDigestNotification({
      digest: { ...digest, breachingCount: 0, topPerformers: [], worstPerformers: [] },
      systemNames: names,
    });
    expect(good.title).toBe("Weekly SLO digest");
    expect(good.importance).toBe("info");
    expect(good.body).not.toContain("Best performers");
  });
});

describe("deliverSloDigest", () => {
  test("dispatches the digest alert type about the single All SLOs resource", async () => {
    const calls: unknown[] = [];
    let asked: string[] = [];
    await deliverSloDigest({
      digest,
      notificationClient: {
        notifyFollowers: async (input) => {
          calls.push(input);
          return undefined as never;
        },
      },
      resolveSystemNames: async (ids) => {
        asked = ids;
        return names;
      },
    });
    expect(asked.toSorted()).toEqual(["sys-a", "sys-b", "sys-c"]);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      alertTypeId: sloDigestAlertType.id,
      about: [
        { targetTypeId: sloDigestTarget.id, resourceKey: SLO_DIGEST_RESOURCE.key },
      ],
      title: "Weekly SLO digest: 1 missed",
      subjects: [{ id: SLO_DIGEST_RESOURCE.key, name: SLO_DIGEST_RESOURCE.label }],
    });
  });
});

describe("createSloDigestAccessResolver", () => {
  /** A fake auth client: `holders` maps a rule id to the users holding it. */
  // Mirrors auth: a holder of a higher level (manage) satisfies read.
  const holds = (holders: Record<string, string[]>, id: string, accessRule: string) =>
    isRuleGranted({
      granted: Object.entries(holders)
        .filter(([, ids]) => ids.includes(id))
        .map(([rule]) => rule),
      rule: accessRule,
    });
  const authClient = (
    holders: Record<string, string[]>,
    vouchedTeams: Record<string, string[]> = {},
  ): SloDigestAuthClient => ({
    filterUsersByAccessRule: async ({ userIds, accessRule }) =>
      userIds.filter((id) => holds(holders, id, accessRule)),
    filterTeamsVouchedByManagers: async ({ teamIds, accessRule }) => ({
      teamIds: teamIds.filter((id) => vouchedTeams[accessRule]?.includes(id)),
    }),
  });

  test("global SLO readers and managers may read the digest; others may not", async () => {
    const resolver = createSloDigestAccessResolver({
      authClient: authClient({
        [sloAccess.slo.read.qualifiedId]: ["reader"],
        [sloAccess.slo.manage.qualifiedId]: ["manager"],
      }),
    });
    const readable = await resolver.filterReadable({
      targetTypeId: sloDigestTarget.id,
      principals: ["reader", "manager", "outsider"].map((userId) => ({
        kind: "user" as const,
        userId,
        userType: "user" as const,
      })),
      resourceKeys: [SLO_DIGEST_RESOURCE.key],
    });
    expect(readable.get("reader")).toEqual(new Set([SLO_DIGEST_RESOURCE.key]));
    expect(readable.get("manager")).toEqual(new Set([SLO_DIGEST_RESOURCE.key]));
    expect(readable.has("outsider")).toBe(false);
  });

  test("uses known access rules without asking auth (request path)", async () => {
    let asked = false;
    const resolver = createSloDigestAccessResolver({
      authClient: {
        filterUsersByAccessRule: async () => {
          asked = true;
          return [];
        },
        filterTeamsVouchedByManagers: async () => {
          asked = true;
          return { teamIds: [] };
        },
      },
    });
    const readable = await resolver.filterReadable({
      targetTypeId: sloDigestTarget.id,
      principals: [
        { kind: "user", userId: "u1", userType: "user", accessRules: [sloAccess.slo.read.qualifiedId] },
        { kind: "user", userId: "u2", userType: "user", accessRules: [] },
      ],
      resourceKeys: [SLO_DIGEST_RESOURCE.key],
    });
    expect(asked).toBe(false);
    expect([...readable.keys()]).toEqual(["u1"]);
  });

  test("a team channel gets the digest only while a current manager holds the rule", async () => {
    const resolver = createSloDigestAccessResolver({
      authClient: authClient({}, { [sloAccess.slo.read.qualifiedId]: ["t_vouched"] }),
    });
    const readable = await resolver.filterReadable({
      targetTypeId: sloDigestTarget.id,
      principals: [
        { kind: "team", teamId: "t_vouched" },
        { kind: "team", teamId: "t_unvouched" },
      ],
      resourceKeys: [SLO_DIGEST_RESOURCE.key],
    });
    expect(readable.get("team:t_vouched")).toEqual(new Set([SLO_DIGEST_RESOURCE.key]));
    expect(readable.has("team:t_unvouched")).toBe(false);
  });
});
