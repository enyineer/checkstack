import { describe, expect, it } from "bun:test";
import type { ObjectTuple } from "@checkstack/common";
import { parseRuleId, usersWithObjectAccess } from "./users-with-object-access";

const role = (teamId: string, relation: string): ObjectTuple => ({
  relation,
  subjectType: "team",
  subjectId: teamId,
});
const PRIVATE: ObjectTuple = { relation: "private", subjectType: "public", subjectId: "*" };

const users = ["global", "viewer", "responder", "editor", "owner", "outsider"];
const teamIdsByUser = new Map([
  ["viewer", ["t-viewer"]],
  ["responder", ["t-responder"]],
  ["editor", ["t-editor"]],
  ["owner", ["t-owner"]],
  ["outsider", ["t-other"]],
]);
const tuples = [
  role("t-viewer", "viewer"),
  role("t-responder", "responder"),
  role("t-editor", "editor"),
  role("t-owner", "owner"),
];
const decide = (args: Partial<Parameters<typeof usersWithObjectAccess>[0]>) =>
  usersWithObjectAccess({
    userIds: users,
    globalHolders: new Set(["global"]),
    teamIdsByUser,
    tuples,
    inherited: undefined,
    action: "read",
    ...args,
  });

describe("usersWithObjectAccess", () => {
  it("admits a global-rule holder and every team role strong enough", () => {
    expect(decide({})).toEqual(["global", "viewer", "responder", "editor", "owner"]);
    expect(decide({ action: "operate" })).toEqual(["global", "responder", "editor", "owner"]);
    expect(decide({ action: "manage" })).toEqual(["global", "editor", "owner"]);
  });

  it("leaves out the global-rule holder when the object is private", () => {
    expect(decide({ tuples: [...tuples, PRIVATE] })).toEqual([
      "viewer", "responder", "editor", "owner",
    ]);
  });

  it("follows a role on the parent the object inherits from", () => {
    expect(
      decide({
        tuples: [],
        inherited: {
          kind: "operational",
          parents: [{ id: "sys-1", tuples: [role("t-viewer", "viewer")] }],
        },
      }),
    ).toEqual(["global", "viewer"]);
  });
});

describe("parseRuleId", () => {
  it("splits the type and level, and refuses anything else", () => {
    expect(parseRuleId({ ruleId: "catalog.system.read" })).toEqual({
      objectType: "catalog.system",
      action: "read",
    });
    expect(parseRuleId({ ruleId: "strange" })).toBeUndefined();
    expect(parseRuleId({ ruleId: "a.b.share" })).toBeUndefined();
  });
});
