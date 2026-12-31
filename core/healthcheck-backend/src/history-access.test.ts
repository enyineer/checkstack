import { describe, expect, test } from "bun:test";
import type { AuthUser } from "@checkstack/backend-api";
import type { ReadScope } from "@checkstack/common";
import { PgDialect } from "drizzle-orm/pg-core";
import {
  canReadRunScope,
  historyClausesSql,
  resolveHistoryScope,
} from "./history-access";
import { healthCheckRuns } from "./schema";

/**
 * Behavioral guard of the run-history authorization, the same table for the
 * feed and for one run. The fake below decides like the platform does: a
 * private object ignores the global rule, a team role always counts.
 */
const CHECK_MANAGE = "healthcheck.healthcheck.manage";
const SYSTEM_MANAGE = "catalog.system.manage";
const CHECK = "healthcheck.healthcheck";
const SYSTEM = "catalog.system";

const user = (accessRules: string[]): AuthUser => ({
  type: "user",
  id: "u1",
  accessRules,
});

type Grant = { type: string; id: string; actions: string[] };

function fakeAuth({
  privateIds = [],
  grants = [],
}: {
  privateIds?: string[];
  grants?: Grant[];
}) {
  const granted = ({ objectType, action }: { objectType: string; action: string }) =>
    grants
      .filter((g) => g.type === objectType && g.actions.includes(action))
      .map((g) => g.id);
  return {
    check: async (input: {
      objectType: string;
      objectId: string;
      action: string;
      hasGlobalAccess: boolean;
    }) => ({
      hasAccess:
        granted(input).includes(input.objectId) ||
        (input.hasGlobalAccess && !privateIds.includes(input.objectId)),
    }),
    resolveReadScope: async (input: {
      objectType: string;
      action: string;
      hasGlobalAccess: boolean;
    }): Promise<ReadScope> => {
      const ids = granted(input);
      return input.hasGlobalAccess
        ? { kind: "all", except: privateIds.filter((id) => !ids.includes(id)) }
        : { kind: "ids", ids };
    },
  };
}

const inScope = ({ scope, id }: { scope: ReadScope; id: string }) =>
  scope.kind === "all" ? !scope.except.includes(id) : scope.ids.includes(id);

const RUNS = [
  { configurationId: "open", systemId: "sys" },
  { configurationId: "private-check", systemId: "sys" },
  { configurationId: "open", systemId: "private-sys" },
];
const PRIVATE = ["private-check", "private-sys"];
const manageOf = (type: string, id: string): Grant => ({
  type,
  id,
  actions: ["read", "manage"],
});

const cases: Array<{
  name: string;
  caller: AuthUser | undefined;
  grants?: Grant[];
  visible: boolean[];
}> = [
  { name: "global check manager", caller: user([CHECK_MANAGE]), visible: [true, false, false] },
  { name: "global system manager", caller: user([SYSTEM_MANAGE]), visible: [true, false, false] },
  { name: "wildcard", caller: user(["*"]), visible: [true, false, false] },
  {
    name: "global check manager on the private check's team",
    caller: user([CHECK_MANAGE]),
    grants: [manageOf(CHECK, "private-check")],
    visible: [true, true, false],
  },
  {
    name: "team that manages one check",
    caller: user([]),
    grants: [manageOf(CHECK, "private-check")],
    visible: [false, true, false],
  },
  {
    name: "team that manages the system sees every run of it",
    caller: user([]),
    grants: [manageOf(SYSTEM, "sys")],
    visible: [true, true, false],
  },
  {
    name: "a read role is not enough",
    caller: user([]),
    grants: [{ type: CHECK, id: "open", actions: ["read"] }],
    visible: [false, false, false],
  },
  { name: "read rule only", caller: user(["healthcheck.healthcheck.read"]), visible: [false, false, false] },
  { name: "another plugin's rule", caller: user(["incident.incident.manage"]), visible: [false, false, false] },
  { name: "signed out", caller: undefined, visible: [false, false, false] },
  { name: "service", caller: { type: "service", pluginId: "slo" }, visible: [true, true, true] },
];

describe("run history access", () => {
  for (const { name, caller, grants, visible } of cases) {
    test(name, async () => {
      const auth = fakeAuth({ privateIds: PRIVATE, grants });
      const single = await Promise.all(
        RUNS.map((run) => canReadRunScope({ auth, user: caller, ...run })),
      );
      expect(single).toEqual(visible);

      const scope = await resolveHistoryScope({ auth, user: caller });
      const feed = RUNS.map(
        (run) =>
          scope.kind === "scoped" &&
          scope.clauses.some(
            (clause) =>
              inScope({ scope: clause.configuration, id: run.configurationId }) &&
              inScope({ scope: clause.system, id: run.systemId }),
          ),
      );
      expect(feed).toEqual(visible);
      expect(scope.kind).toBe(visible.includes(true) ? "scoped" : "forbidden");
    });
  }

  test("an auth error throws for the feed and denies one run", async () => {
    const down = async () => {
      throw new Error("auth down");
    };
    const auth = { check: down, resolveReadScope: down };
    await expect(
      resolveHistoryScope({ auth, user: user([CHECK_MANAGE]) }),
    ).rejects.toThrow("auth down");
    await expect(
      canReadRunScope({
        auth,
        user: user([CHECK_MANAGE]),
        configurationId: "open",
        systemId: "sys",
      }),
    ).resolves.toBe(false);
  });
});

describe("historyClausesSql", () => {
  const all: ReadScope = { kind: "all", except: [] };
  const render = (clauses: Parameters<typeof historyClausesSql>[0]["clauses"]) => {
    const filter = historyClausesSql({
      clauses,
      configurationColumn: healthCheckRuns.configurationId,
      systemColumn: healthCheckRuns.systemId,
    });
    return filter && new PgDialect().sqlToQuery(filter);
  };

  test("an unrestricted clause wins over the others", () => {
    expect(
      render([
        { configuration: { kind: "ids", ids: ["a"] }, system: all },
        { configuration: all, system: all },
      ]),
    ).toBeUndefined();
  });

  test("no clause matches nothing", () => {
    expect(render([])?.sql).toBe("false");
  });

  test("clauses are OR-ed, the two sides of one are AND-ed", () => {
    const query = render([
      { configuration: { kind: "ids", ids: ["a"] }, system: all },
      {
        configuration: { kind: "all", except: ["p"] },
        system: { kind: "all", except: ["s"] },
      },
    ]);
    expect(query?.sql).toContain(" or ");
    expect(query?.sql).toContain("not in");
    expect(query?.params).toEqual(["a", "p", "s"]);
  });
});
