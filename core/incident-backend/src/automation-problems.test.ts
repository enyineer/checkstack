/**
 * `incident.create` with `fromProblemIds`: the automation links problems
 * exactly like the RPC `createIncident({ fromProblemIds })` does. The acting
 * principal is the automation's `runAs` service account; it must read every
 * problem BEFORE the incident is written, and the problem details go only into
 * ONE internal update.
 */
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { describe, expect, it, mock } from "bun:test";
import { ORPCError } from "@orpc/server";
import type { AuthUser } from "@checkstack/backend-api";
import type { ProblemLinkHandle } from "@checkstack/problems-backend-api";
import type { ProblemSummary } from "@checkstack/problems-common";
import { createMockLogger, stubRpcClient } from "@checkstack/test-utils-backend";
import { createIncidentActions, planProblemIds } from "./automations";
import type { IncidentService } from "./service";

const SERVICE_ACCOUNT: AuthUser = {
  type: "application",
  id: "app-bot",
  name: "Bot",
  roles: [],
  accessRules: [],
  teamIds: [],
};

function summary(id: string): ProblemSummary {
  return {
    id,
    kindId: "healthcheck.system-health",
    kindLabel: "Health check failing",
    icon: "HeartPulse",
    title: `HTTP check api-latency failing (${id})`,
    summary: null,
    severity: "error",
    state: "open",
    systemId: "sys-1",
    environmentId: null,
    openedAt: new Date("2026-01-01T00:00:00Z"),
    lastBadAt: new Date("2026-01-01T00:00:00Z"),
    recoveringSince: null,
    closeAt: null,
    closedAt: null,
    flapCount: 0,
    flapStartedAt: null,
    occurrence: 1,
    href: `/problems/${id}`,
  };
}

function incident(id: string) {
  return {
    id,
    number: 7,
    title: "Payments degraded",
    status: "investigating" as const,
    severity: "major" as const,
    systemIds: ["sys-1"],
  };
}

/**
 * A fake link handle that lets `app-bot` read only `readable` problems and
 * records every call into the shared `order` log.
 */
function harness({
  readable,
  reused = false,
}: {
  readable: string[];
  reused?: boolean;
}) {
  const order: string[] = [];
  const linked = new Map<string, Set<string>>();
  const assertReadable = mock(
    async ({ problemIds, actor }: { problemIds: string[]; actor: AuthUser }) => {
      order.push("assertReadable");
      const isServiceAccount = actor.type === "application" && actor.id === "app-bot";
      const denied = problemIds.filter((id) => !isServiceAccount || !readable.includes(id));
      if (denied.length > 0) {
        throw new ORPCError("FORBIDDEN", { message: `Cannot read problem(s): ${denied.join(", ")}` });
      }
    },
  );
  const link = mock(async ({ problemId, objectId }: { problemId: string; objectId: string }) => {
    order.push(`link:${problemId}`);
    const set = linked.get(objectId) ?? new Set<string>();
    set.add(problemId);
    linked.set(objectId, set);
  });
  const handle: ProblemLinkHandle = {
    link,
    unlink: async () => {},
    deleteForObject: async () => {},
    assertReadable,
    listLinked: async ({ objectId }) => [...(linked.get(objectId) ?? [])].map(summary),
  };
  const createIncident = mock(async (_input: Record<string, unknown>, _userId?: string, id?: string) => {
    order.push("createIncident");
    return incident(id ?? "inc-new");
  });
  const createIncidentDedupedForSystem = mock(async () => {
    order.push(reused ? "reuse" : "createIncident");
    return { incident: incident("inc-open"), reused };
  });
  const addUpdate = mock(
    async (input: { incidentId: string; message: string; visibility?: string }, _userId?: string) => {
      order.push(`addUpdate:${input.visibility ?? "public"}`);
      return { id: "upd-1", ...input };
    },
  );
  const findActiveIncidentForSystem = mock(async () => (reused ? incident("inc-open") : undefined));
  const service = {
    createIncident,
    createIncidentDedupedForSystem,
    addUpdate,
    findActiveIncidentForSystem,
    getIncident: async (id: string) => incident(id),
  } as unknown as IncidentService;
  const resolveRunPrincipal = mock(async ({ runAs }: { runAs: string }) =>
    runAs === "app-bot" ? SERVICE_ACCOUNT : undefined,
  );
  const changed = mock(async () => {});
  const action = createIncidentActions({
    service,
    problemLinks: handle,
    resolveRunPrincipal,
    aftermath: { refresh: async () => {}, created: async () => {}, changed },
  }).find((candidate) => candidate.id === "create")!;
  return {
    action,
    order,
    linked,
    assertReadable,
    link,
    createIncident,
    addUpdate,
    changed,
    resolveRunPrincipal,
  };
}

const context = {
  runAsAccess: fakeRunAsAccess({ id: "app-bot" }),
  consumedArtifacts: {},
  runId: "run-1",
  automationId: "auto-1",
  contextKey: null,
  runAs: "app-bot",
  logger: createMockLogger(),
  getService: async <T,>(): Promise<T> => {
    throw new Error("not used");
  },
  rpcClient: stubRpcClient({
    forPlugin: () => ({ getSystem: async ({ systemId }: { systemId: string }) => ({ id: systemId }) }),
  }),
};

const baseConfig = {
  title: "Payments degraded",
  severity: "major",
  systemIds: ["sys-1"],
  suppressNotifications: false,
  dedupe_open_for_system: false,
};

describe("incident.create links problems (fromProblemIds)", () => {
  it("checks reads with the runAs principal BEFORE the insert, then links and posts one internal update", async () => {
    const h = harness({ readable: ["p1", "p2"] });
    const result = await h.action.execute({
      ...context,
      config: { ...baseConfig, fromProblemIds: ["p1", "p2"] } as never,
    });
    expect(result.ok).toBe(true);
    expect(h.resolveRunPrincipal).toHaveBeenCalledWith({ runAs: "app-bot" });
    expect(h.assertReadable.mock.calls[0]![0]).toEqual({ problemIds: ["p1", "p2"], actor: SERVICE_ACCOUNT });
    expect(h.order).toEqual(["assertReadable", "createIncident", "link:p1", "link:p2", "addUpdate:internal"]);
    expect([...(h.linked.get(String(result.externalId)) ?? [])]).toEqual(["p1", "p2"]);
    expect(h.changed).toHaveBeenCalledTimes(1);
  });

  it("keeps problem details out of the public incident: only the internal update names them", async () => {
    const h = harness({ readable: ["p1"] });
    await h.action.execute({ ...context, config: { ...baseConfig, fromProblemIds: ["p1"] } as never });
    const createInput = h.createIncident.mock.calls[0]![0];
    expect(JSON.stringify(createInput)).not.toContain("api-latency");
    expect(createInput).not.toHaveProperty("fromProblemIds");
    const update = h.addUpdate.mock.calls[0]![0];
    expect(update.visibility).toBe("internal");
    expect(update.message).toContain("Opened from the problem(s)");
    expect(update.message).toContain("api-latency");
  });

  it("refuses the whole step when the service account cannot read a problem: nothing is created or linked", async () => {
    const h = harness({ readable: ["p1"] });
    const result = await h.action.execute({
      ...context,
      config: { ...baseConfig, fromProblemIds: ["p1", "p-secret"] } as never,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("p-secret");
    expect(h.createIncident).not.toHaveBeenCalled();
    expect(h.link).not.toHaveBeenCalled();
    expect(h.addUpdate).not.toHaveBeenCalled();
  });

  it("fails closed without a service account (runAs) or when it cannot be resolved", async () => {
    for (const runAs of [null, "app-gone"]) {
      const h = harness({ readable: ["p1"] });
      const result = await h.action.execute({
        ...context,
        runAs,
        config: { ...baseConfig, fromProblemIds: ["p1"] } as never,
      });
      expect(result.ok).toBe(false);
      expect(h.assertReadable).not.toHaveBeenCalled();
      expect(h.createIncident).not.toHaveBeenCalled();
    }
  });

  it("fails closed when the problems platform is absent", async () => {
    const createIncident = mock(async () => incident("inc-new"));
    const action = createIncidentActions({
      service: { createIncident } as unknown as IncidentService,
    }).find((candidate) => candidate.id === "create")!;
    const result = await action.execute({
      ...context,
      config: { ...baseConfig, fromProblemIds: ["p1"] } as never,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/Problems are not available/);
    expect(createIncident).not.toHaveBeenCalled();
  });

  it("links to the reused open incident with the 'linked' wording", async () => {
    const h = harness({ readable: ["p1"], reused: true });
    const result = await h.action.execute({
      ...context,
      config: { ...baseConfig, dedupe_open_for_system: true, fromProblemIds: ["p1"] } as never,
    });
    expect(result.ok).toBe(true);
    expect(result.externalId).toBe("inc-open");
    expect(h.order).toEqual(["assertReadable", "reuse", "link:p1", "addUpdate:internal"]);
    expect(h.addUpdate.mock.calls[0]![0].message).toContain("Linked");
  });

  it("does nothing problem-related without problem ids", async () => {
    const h = harness({ readable: [] });
    const result = await h.action.execute({ ...context, config: baseConfig as never });
    expect(result.ok).toBe(true);
    expect(h.resolveRunPrincipal).not.toHaveBeenCalled();
    expect(h.assertReadable).not.toHaveBeenCalled();
    expect(h.addUpdate).not.toHaveBeenCalled();
  });

  it("ignores empty rendered rows and duplicates", () => {
    expect(planProblemIds({ config: { fromProblemIds: [" p1 ", "", "  ", "p1", "p2"] } })).toEqual(["p1", "p2"]);
    expect(planProblemIds({ config: {} })).toEqual([]);
  });

  it("caps the config at 20 problem ids", () => {
    const h = harness({ readable: [] });
    const schema = h.action.config.schema;
    const ids = (n: number) => Array.from({ length: n }, (_, i) => `p${i}`);
    expect(schema.safeParse({ ...baseConfig, fromProblemIds: ids(20) }).success).toBe(true);
    expect(schema.safeParse({ ...baseConfig, fromProblemIds: ids(21) }).success).toBe(false);
  });
});

describe("incident.create dry run with fromProblemIds", () => {
  it("reports a problem the service account cannot read, and writes nothing", async () => {
    const h = harness({ readable: ["p1"] });
    const result = await h.action.dryRun!({
      ...context,
      config: { ...baseConfig, fromProblemIds: ["p1", "p-secret"] } as never,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("p-secret");
    expect(h.createIncident).not.toHaveBeenCalled();
    expect(h.link).not.toHaveBeenCalled();
  });

  it("summarizes the links it would make, and writes nothing", async () => {
    const h = harness({ readable: ["p1", "p2"] });
    const result = await h.action.dryRun!({
      ...context,
      config: { ...baseConfig, fromProblemIds: ["p1", "p2"] } as never,
    });
    expect(result.ok).toBe(true);
    expect(result.dryRun?.summary).toContain("link 2 problem(s) in an internal update");
    expect(result.dryRun?.payload).toMatchObject({ problemIds: ["p1", "p2"] });
    expect(h.createIncident).not.toHaveBeenCalled();
    expect(h.link).not.toHaveBeenCalled();
    expect(h.addUpdate).not.toHaveBeenCalled();
  });
});
