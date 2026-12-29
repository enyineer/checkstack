import { describe, expect, test } from "bun:test";
import {
  attachedSystemIdsOf,
  chunked,
  computePolicyWarnings,
} from "./policy-warnings";

const level = (
  targets: Array<{ kind: "user" | "schedule" | "team"; id: string }>,
) => ({
  timeoutMinutes: 5,
  targets,
  callFlowId: null,
});

const run = ({
  levels,
  operators = [],
  responders = [],
  participants = [] as string[],
  attached = null as string[] | null,
  /** Which systems each team-grant holder may operate (default: all of `attached`). */
  operableSystems = {} as Record<string, string[]>,
  /** People no channel outside the app reaches. */
  unreachable = [],
}: {
  levels: ReturnType<typeof level>[];
  operators?: string[];
  /** People with a team Responder grant on a system, but no global operate rule. */
  responders?: string[];
  participants?: string[];
  attached?: string[] | null;
  operableSystems?: Record<string, string[]>;
  unreachable?: string[];
}) =>
  computePolicyWarnings({
    levels,
    attachedSystemIds: attached,
    nativeScheduleParticipants: async () => participants,
    usersWithOperate: async ({ userIds }) =>
      userIds.filter((id) => operators.includes(id)),
    usersWithTeamOperate: async ({ userIds, systemIds }) =>
      userIds.filter((id) => {
        if (!responders.includes(id)) return false;
        if (systemIds === null) return true;
        const operable = operableSystems[id] ?? systemIds;
        return systemIds.some((s) => operable.includes(s));
      }),
    usersWithoutAlertChannel: async ({ userIds }) =>
      userIds.filter((id) => unreachable.includes(id)),
    userNames: async ({ ids }) =>
      new Map(ids.map((id) => [id, id.toUpperCase()])),
  });

describe("computePolicyWarnings", () => {
  test("warns about people no channel outside the app reaches, scheduled ones included", async () => {
    const warnings = await run({
      levels: [level([{ kind: "user", id: "ann" }, { kind: "schedule", id: "s1" }])],
      participants: ["bob", "cid"],
      operators: ["ann", "bob", "cid"],
      unreachable: ["bob"],
    });
    expect(warnings.map(({ kind, name }) => ({ kind, name }))).toEqual([
      { kind: "no-alert-channel", name: "BOB" },
    ]);
  });

  test("warns about a person target without the operate rule, not about one with it", async () => {
    const warnings = await run({
      levels: [
        level([
          { kind: "user", id: "ann" },
          { kind: "user", id: "bob" },
        ]),
      ],
      operators: ["ann"],
    });
    expect(warnings.map((w) => [w.userId, w.name])).toEqual([["bob", "BOB"]]);
  });

  test("includes the participants of a native schedule target, once", async () => {
    const warnings = await run({
      levels: [
        level([
          { kind: "schedule", id: "s1" },
          { kind: "user", id: "cy" },
        ]),
      ],
      participants: ["cy", "dee"],
    });
    expect(warnings.map((w) => w.userId).toSorted()).toEqual(["cy", "dee"]);
  });

  test("a policy that reaches only teams or nobody has nothing to warn about", async () => {
    expect(
      await run({ levels: [level([{ kind: "team", id: "t1" }])] }),
    ).toEqual([]);
  });

  test("no warning when everyone may operate", async () => {
    expect(
      await run({
        levels: [level([{ kind: "user", id: "ann" }])],
        operators: ["ann"],
      }),
    ).toEqual([]);
  });

  test("a team Responder grant counts: no warning for someone who can operate through a team", async () => {
    const warnings = await run({
      levels: [
        level([
          { kind: "user", id: "ann" },
          { kind: "user", id: "bob" },
          { kind: "user", id: "cy" },
        ]),
      ],
      operators: ["ann"], // global rule
      responders: ["bob"], // team Responder grant only
    });
    // Only cy has neither.
    expect(warnings.map((w) => w.userId)).toEqual(["cy"]);
  });

  test("a Responder through a team also covers the participants of a native schedule", async () => {
    const warnings = await run({
      levels: [level([{ kind: "schedule", id: "s1" }])],
      participants: ["dee", "eve"],
      responders: ["dee"],
    });
    expect(warnings.map((w) => w.userId)).toEqual(["eve"]);
  });

  test("the team lookup only runs for people without the global rule", async () => {
    const asked: string[][] = [];
    await computePolicyWarnings({
      levels: [
        level([
          { kind: "user", id: "ann" },
          { kind: "user", id: "bob" },
        ]),
      ],
      attachedSystemIds: null,
      usersWithoutAlertChannel: async () => [],
      nativeScheduleParticipants: async () => [],
      usersWithOperate: async () => ["ann"],
      usersWithTeamOperate: async ({ userIds }) => {
        asked.push(userIds);
        return [];
      },
      userNames: async ({ ids }) => new Map(ids.map((id) => [id, id])),
    });
    expect(asked).toEqual([["bob"]]);
  });
});

describe("computePolicyWarnings per attached system", () => {
  const people = level([
    { kind: "user", id: "glob" },
    { kind: "user", id: "onAttached" },
    { kind: "user", id: "onOther" },
    { kind: "user", id: "nobody" },
  ]);

  test("a team grant counts only on a system the policy is attached to", async () => {
    const warnings = await run({
      levels: [people],
      attached: ["sys-a", "sys-b"],
      operators: ["glob"],
      responders: ["onAttached", "onOther"],
      operableSystems: { onAttached: ["sys-b"], onOther: ["sys-z"] },
    });
    // glob: global rule. onAttached: Responder on an attached system. onOther:
    // Responder only on an unrelated system -> warned. nobody -> warned.
    expect(warnings.map((w) => w.userId).toSorted()).toEqual([
      "nobody",
      "onOther",
    ]);
  });

  test("a native schedule participant is judged against the attached systems too", async () => {
    const warnings = await run({
      levels: [level([{ kind: "schedule", id: "s1" }])],
      participants: ["p1", "p2"],
      attached: ["sys-a"],
      responders: ["p1", "p2"],
      operableSystems: { p1: ["sys-a"], p2: ["sys-q"] },
    });
    expect(warnings.map((w) => w.userId)).toEqual(["p2"]);
  });

  test("an unattached policy falls back to a Responder grant on any system", async () => {
    const warnings = await run({
      levels: [people],
      attached: null,
      operators: ["glob"],
      responders: ["onOther"],
      operableSystems: { onOther: ["sys-z"] },
    });
    expect(warnings.map((w) => w.userId).toSorted()).toEqual([
      "nobody",
      "onAttached",
    ]);
  });
});

describe("attachedSystemIdsOf", () => {
  const groups = async () => new Map([["g1", ["s2", "s3"]]]);
  const teams = async ({ teamIds }: { teamIds: string[] }) =>
    teamIds.includes("t1") ? ["s3", "s4"] : [];

  test("is null without attachments", async () => {
    expect(
      await attachedSystemIdsOf({
        attachments: [],
        groupMembership: groups,
        systemIdsOfTeams: teams,
      }),
    ).toBeNull();
  });

  test("resolves systems, groups and teams to a de-duplicated system set", async () => {
    const ids = await attachedSystemIdsOf({
      attachments: [
        { targetKind: "system", targetId: "s1" },
        { targetKind: "group", targetId: "g1" },
        { targetKind: "team", targetId: "t1" },
      ],
      groupMembership: groups,
      systemIdsOfTeams: teams,
    });
    expect(ids?.toSorted()).toEqual(["s1", "s2", "s3", "s4"]);
  });

  test("an attached group with no members yields an empty set, not null", async () => {
    const ids = await attachedSystemIdsOf({
      attachments: [{ targetKind: "group", targetId: "empty" }],
      groupMembership: groups,
      systemIdsOfTeams: teams,
    });
    expect(ids).toEqual([]);
  });
});

describe("chunked", () => {
  test("splits into batches of at most size", () => {
    expect(chunked({ items: [1, 2, 3, 4, 5], size: 2 })).toEqual([
      [1, 2],
      [3, 4],
      [5],
    ]);
    expect(chunked({ items: [], size: 2 })).toEqual([]);
  });
});
