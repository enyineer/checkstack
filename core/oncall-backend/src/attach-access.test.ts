import { describe, expect, test } from "bun:test";
import { authAccess } from "@checkstack/auth-common";
import {
  attachCallerOf,
  canAttachToTeam,
  canTargetTeam,
  canTargetUser,
  keepReadableSources,
  unreadableIds,
  type AttachCaller,
} from "./attach-access";

const service: AttachCaller = { kind: "service" };
const teamAdmin: AttachCaller = {
  kind: "user",
  userId: "u1",
  accessRules: [authAccess.teams.manage.qualifiedId],
};
const teamReader: AttachCaller = {
  kind: "user",
  userId: "u2",
  accessRules: [authAccess.teams.read.qualifiedId],
};
const plainUser: AttachCaller = { kind: "user", userId: "u3", accessRules: [] };
const anonymous: AttachCaller = { kind: "other" };

describe("unreadableIds (attach and policy references)", () => {
  const ids = ["a", "b", "c"];
  test("a global reader (scope all) can read everything", () => {
    expect(unreadableIds({ scope: { kind: "all", except: [] }, ids })).toEqual(
      [],
    );
  });
  test("a global reader minus team-private objects is refused those", () => {
    expect(
      unreadableIds({ scope: { kind: "all", except: ["b"] }, ids }),
    ).toEqual(["b"]);
  });
  test("a team-grant holder can read only the granted ids", () => {
    expect(unreadableIds({ scope: { kind: "ids", ids: ["a"] }, ids })).toEqual([
      "b",
      "c",
    ]);
  });
  test("a caller with no read scope is refused everything", () => {
    expect(unreadableIds({ scope: { kind: "ids", ids: [] }, ids })).toEqual(
      ids,
    );
  });
  test("duplicates are reported once", () => {
    expect(
      unreadableIds({ scope: { kind: "ids", ids: [] }, ids: ["a", "a"] }),
    ).toEqual(["a"]);
  });
});

describe("canAttachToTeam", () => {
  test("service and team admin may, a manager of the team may", () => {
    for (const [caller, isManager] of [
      [service, false],
      [teamAdmin, false],
      [plainUser, true],
    ] as const) {
      expect(canAttachToTeam({ caller, isManager, teamExists: true })).toBe(
        "allowed",
      );
    }
  });
  test("a plain member, a team reader and anonymous may not", () => {
    for (const caller of [plainUser, teamReader, anonymous]) {
      expect(
        canAttachToTeam({ caller, isManager: false, teamExists: true }),
      ).toBe("forbidden");
    }
  });
  test("an unknown team is reported only to a caller who passed", () => {
    expect(
      canAttachToTeam({
        caller: teamAdmin,
        isManager: false,
        teamExists: false,
      }),
    ).toBe("team-not-found");
    expect(
      canAttachToTeam({
        caller: plainUser,
        isManager: false,
        teamExists: false,
      }),
    ).toBe("forbidden");
  });
});

describe("canTargetTeam (escalation targets)", () => {
  test("service, team readers and admins, and members may", () => {
    for (const [caller, isMember] of [
      [service, false],
      [teamReader, false],
      [teamAdmin, false],
      [plainUser, true],
    ] as const) {
      expect(canTargetTeam({ caller, isMember, teamExists: true })).toBe(
        "allowed",
      );
    }
  });
  test("a non-member without the rule and anonymous may not", () => {
    expect(
      canTargetTeam({ caller: plainUser, isMember: false, teamExists: true }),
    ).toBe("forbidden");
    expect(
      canTargetTeam({ caller: anonymous, isMember: true, teamExists: true }),
    ).toBe("forbidden");
  });
  test("an unknown team is reported only to a caller who passed", () => {
    expect(
      canTargetTeam({ caller: service, isMember: false, teamExists: false }),
    ).toBe("team-not-found");
    expect(
      canTargetTeam({ caller: plainUser, isMember: false, teamExists: false }),
    ).toBe("forbidden");
  });
});

describe("canTargetUser (escalation targets)", () => {
  const usersReader: AttachCaller = {
    kind: "user",
    userId: "u4",
    accessRules: [authAccess.users.read.qualifiedId],
  };
  const target = (
    caller: AttachCaller,
    managesAnyTeam = false,
    targetUserId = "someone",
  ) => canTargetUser({ caller, targetUserId, managesAnyTeam });

  test("a service, a users reader, a team admin and a team manager may name anyone", () => {
    expect(target(service)).toBe(true);
    expect(target(usersReader)).toBe(true);
    expect(target(teamAdmin)).toBe(true);
    expect(target(plainUser, true)).toBe(true);
  });
  test("a plain user without directory access may only name themselves", () => {
    expect(target(plainUser)).toBe(false);
    expect(target(plainUser, false, "u3")).toBe(true);
  });
  test("a team reader (no user directory right) and anonymous may not", () => {
    expect(target(teamReader)).toBe(false);
    expect(target(anonymous, true, "x")).toBe(false);
  });
});

describe("attachCallerOf", () => {
  test("maps every principal type", () => {
    expect(attachCallerOf({ type: "service" })).toEqual({ kind: "service" });
    expect(
      attachCallerOf({ type: "user", id: "x", accessRules: ["r"] }),
    ).toEqual({
      kind: "user",
      userId: "x",
      accessRules: ["r"],
    });
    expect(attachCallerOf({ type: "application" })).toEqual({ kind: "other" });
    expect(attachCallerOf(undefined)).toEqual({ kind: "other" });
  });
});

describe("keepReadableSources (who-is-on-call hides a private schedule or policy)", () => {
  const answer = {
    schedule: { id: "s1", name: "Secret rota" },
    policy: { id: "p1", name: "Secret policy" },
    current: ["alice"],
  };
  const all = { kind: "all", except: [] } as const;
  const none = { kind: "ids", ids: [] } as const;

  test("a caller who can read both sees both", () => {
    expect(
      keepReadableSources({
        result: answer,
        scheduleScope: all,
        policyScope: all,
      }),
    ).toBe(answer);
  });
  test("a caller who can read neither still sees who is on call, without the names", () => {
    const out = keepReadableSources({
      result: answer,
      scheduleScope: none,
      policyScope: none,
    });
    expect(out.schedule).toBeNull();
    expect(out.policy).toBeNull();
    expect(out.current).toEqual(["alice"]);
  });
  test("the schedule and the policy are decided separately", () => {
    const out = keepReadableSources({
      result: answer,
      scheduleScope: { kind: "ids", ids: ["s1"] },
      policyScope: none,
    });
    expect(out.schedule).toEqual({ id: "s1", name: "Secret rota" });
    expect(out.policy).toBeNull();
  });
  test("a team-private object (scope all except it) is hidden", () => {
    const out = keepReadableSources({
      result: answer,
      scheduleScope: { kind: "all", except: ["s1"] },
      policyScope: all,
    });
    expect(out.schedule).toBeNull();
  });
  test("an answer with nothing attached passes through", () => {
    const empty = { schedule: null, policy: null };
    expect(
      keepReadableSources({
        result: empty,
        scheduleScope: none,
        policyScope: none,
      }),
    ).toBe(empty);
  });
});
