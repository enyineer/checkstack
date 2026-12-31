import { describe, expect, it } from "bun:test";
import type { AuthService } from "@checkstack/backend-api";
import {
  defineResource,
  evaluateAccess,
  type ObjectTuple,
} from "@checkstack/common";
import {
  createRunAsAccess,
  NO_RUN_AS_PROBLEM,
  refusedBy,
  runAsProblems,
} from "./run-as-access";

const system = defineResource({
  plugin: { pluginId: "catalog" },
  id: "system",
  label: "System",
  labelPlural: "Systems",
  levels: {
    read: { description: "Read systems" },
    manage: { description: "Manage systems" },
  },
});
const ticket = defineResource({
  plugin: { pluginId: "tickets" },
  id: "ticket",
  label: "Ticket",
  labelPlural: "Tickets",
  levels: {
    read: { description: "Read tickets" },
    operate: { description: "Answer tickets" },
    manage: { description: "Manage tickets" },
  },
});

const team = (relation: string): ObjectTuple => ({
  relation,
  subjectType: "team",
  subjectId: "team-1",
});
const PRIVATE: ObjectTuple = {
  relation: "private",
  subjectType: "public",
  subjectId: "*",
};

type ListArgs = Parameters<AuthService["listAccessibleObjectIds"]>[0];

function world({
  accessRules = [],
  tuples = {},
}: {
  accessRules?: string[];
  tuples?: Record<string, ObjectTuple[]>;
}) {
  const calls: ListArgs[] = [];
  const access = createRunAsAccess({
    principal: {
      type: "application",
      id: "app-1",
      name: "Runner",
      accessRules,
    },
    auth: {
      listAccessibleObjectIds: async (args) => {
        calls.push(args);
        return args.objectIds.filter((id) =>
          evaluateAccess({
            action: args.action,
            hasGlobalAccess: args.hasGlobalAccess,
            userTeamIds: ["team-1"],
            tuples: tuples[`${args.objectType}:${id}`] ?? [],
          }),
        );
      },
    },
  });
  return { access, calls };
}

const operate = { rule: ticket.rules.operate, ids: ["t1"] };

describe("runAsProblems: who may act on an object", () => {
  const verdict = async (args: Parameters<typeof world>[0]) =>
    (await runAsProblems({ runAsAccess: world(args).access, requires: [operate] }))
      .length === 0;

  it("allows the global rule, a higher level and the wildcard", async () => {
    expect(await verdict({ accessRules: ["tickets.ticket.operate"] })).toBe(true);
    expect(await verdict({ accessRules: ["tickets.ticket.manage"] })).toBe(true);
    expect(await verdict({ accessRules: ["*"] })).toBe(true);
  });

  it("allows a team role of the level and refuses a lower one", async () => {
    expect(
      await verdict({ tuples: { "tickets.ticket:t1": [team("responder")] } }),
    ).toBe(true);
    expect(
      await verdict({ tuples: { "tickets.ticket:t1": [team("viewer")] } }),
    ).toBe(false);
  });

  it("refuses an account with neither, or only a lower rule", async () => {
    expect(await verdict({})).toBe(false);
    expect(await verdict({ accessRules: ["tickets.ticket.read"] })).toBe(false);
  });

  it("does not open a private object to the global rule", async () => {
    const accessRules = ["tickets.ticket.manage"];
    expect(
      await verdict({ accessRules, tuples: { "tickets.ticket:t1": [PRIVATE] } }),
    ).toBe(false);
    expect(
      await verdict({
        accessRules,
        tuples: { "tickets.ticket:t1": [PRIVATE, team("responder")] },
      }),
    ).toBe(true);
  });

  it("refuses a step without a service account", async () => {
    expect(
      await runAsProblems({ runAsAccess: undefined, requires: [operate] }),
    ).toEqual([NO_RUN_AS_PROBLEM]);
  });

  it("names the object, the account and the missing rule", async () => {
    const [problem] = await runAsProblems({
      runAsAccess: world({}).access,
      requires: [operate],
    });
    // The kind of object, never its id.
    expect(problem).toContain("A chosen ticket");
    expect(problem).not.toContain("t1");
    expect(problem).toContain('"Runner"');
    expect(problem).toContain("tickets.ticket.operate");
  });

  it("reports every requirement and every id once", async () => {
    const problems = await runAsProblems({
      runAsAccess: world({ accessRules: ["catalog.system.read"] }).access,
      requires: [
        { rule: ticket.rules.manage, ids: ["t1", "t2", "t1"] },
        { rule: system.rules.read, ids: ["s1"] },
      ],
    });
    // One sentence per requirement, however many ids it refuses.
    expect(problems).toHaveLength(1);
  });
});

describe("runAsProblems: records guarded by a parent", () => {
  const onSystem = {
    rule: ticket.rules.operate,
    ids: ["s1"],
    parentType: system.type,
  };
  const count = async (
    args: Parameters<typeof world>[0],
    creates?: true,
  ): Promise<number> =>
    (
      await runAsProblems({
        runAsAccess: world(args).access,
        requires: [{ ...onSystem, creates }],
      })
    ).length;

  it("accepts the rule or a team role on the parent", async () => {
    expect(await count({ accessRules: ["tickets.ticket.operate"] })).toBe(0);
    expect(
      await count({ tuples: { "catalog.system:s1": [team("responder")] } }),
    ).toBe(0);
    expect(await count({})).toBe(1);
  });

  it("accepts the parent's own global rule only for a create", async () => {
    const accessRules = ["catalog.system.manage"];
    expect(await count({ accessRules })).toBe(1);
    expect(await count({ accessRules }, true)).toBe(0);
    expect(await count({ accessRules: ["catalog.system.read"] }, true)).toBe(1);
  });
});

it("asks for many ids in bounded calls", async () => {
  const { access, calls } = world({ accessRules: ["*"] });
  const ids = Array.from({ length: 1100 }, (_, i) => `t${i}`);
  const found = await access.accessibleIds({ rule: ticket.rules.read, ids });
  expect(found.size).toBe(1100);
  expect(calls.map((call) => call.objectIds.length)).toEqual([500, 500, 100]);
});

it("refusedBy turns problems into a failed step", () => {
  expect(refusedBy({ problems: [] })).toBeUndefined();
  expect(refusedBy({ problems: ["a.", "b."] })).toEqual({ ok: false, error: "a. b." });
});
