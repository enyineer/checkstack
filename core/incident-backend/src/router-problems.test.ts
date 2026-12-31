import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, it, mock } from "bun:test";
import { call, ORPCError } from "@orpc/server";
import type { RpcContext } from "@checkstack/backend-api";
import { createMockRpcContext } from "@checkstack/test-utils-backend";
import type { ProblemLinkHandle } from "@checkstack/problems-backend-api";
import type { ProblemSummary } from "@checkstack/problems-common";
import { incidentAccess } from "@checkstack/incident-common";
import { createRouter } from "./router";

/**
 * Opening an incident from problems and linking/unlinking problems. The
 * problem side is a fake link handle whose `assertReadable` lets the caller
 * read only `readable` problems, exactly like the platform's per-kind gate.
 */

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

function fakeLinks({ readable }: { readable: string[] }) {
  const linked = new Map<string, Set<string>>();
  const link = mock(async ({ problemId, objectId }: { problemId: string; objectId: string; label?: string }) => {
    const set = linked.get(objectId) ?? new Set<string>();
    set.add(problemId);
    linked.set(objectId, set);
  });
  const unlink = mock(async ({ problemId, objectId }: { problemId: string; objectId: string }) => {
    linked.get(objectId)?.delete(problemId);
  });
  const deleteForObject = mock(async ({ objectId }: { objectId: string }) => {
    linked.delete(objectId);
  });
  const handle: ProblemLinkHandle = {
    link,
    unlink,
    deleteForObject,
    assertReadable: async ({ problemIds }) => {
      const denied = problemIds.filter((id) => !readable.includes(id));
      if (denied.length > 0) {
        throw new ORPCError("FORBIDDEN", { message: `Cannot read problem(s): ${denied.join(", ")}` });
      }
    },
    listLinked: async ({ objectId }) =>
      [...(linked.get(objectId) ?? [])].filter((id) => readable.includes(id)).map(summary),
  };
  return { handle, link, unlink, deleteForObject, linked };
}

function incident(id: string) {
  return {
    id,
    number: 7,
    reference: "INC-7",
    title: "Payments degraded",
    status: "investigating",
    severity: "major",
    suppressNotifications: false,
    healthOverride: null,
    systemIds: ["sys-1"],
    createdAt: new Date("2026-01-01T00:00:00Z"),
    updatedAt: new Date("2026-01-01T00:00:00Z"),
    updates: [],
    links: [],
  };
}

function buildRouter({ readable }: { readable: string[] }) {
  const links = fakeLinks({ readable });
  const createIncident = mock(async (input: Record<string, unknown>, _userId?: string, id?: string) => ({
    ...incident(id ?? "inc-new"),
    title: String(input.title),
  }));
  const addUpdate = mock(async (input: { incidentId: string; message: string; visibility?: string }, _userId?: string) => ({
    id: "upd-1",
    incidentId: input.incidentId,
    message: input.message,
    visibility: input.visibility ?? "public",
    createdAt: new Date(),
    editHistory: [],
  }));
  const getIncident = mock(async (id: string) => (id === "inc-missing" ? undefined : incident(id)));
  const deleteIncident = mock(async () => true);
  const service = {
    createIncident,
    addUpdate,
    getIncident,
    deleteIncident,
  } as unknown as Parameters<typeof createRouter>[0]["service"];
  const broadcast = mock(async () => {});
  const router = createRouter({
    service,
    signalService: { broadcast } as unknown as Parameters<typeof createRouter>[0]["signalService"],
    catalogClient: { getSystem: async () => undefined } as unknown as Parameters<
      typeof createRouter
    >[0]["catalogClient"],
    notificationClient: {
      notifyFollowers: async () => {},
      upsertNotificationResource: async () => ({ success: true }),
      removeNotificationResource: async () => ({ removedFollows: 0 }),
    } as unknown as Parameters<typeof createRouter>[0]["notificationClient"],
    authClient: { getUserById: async () => undefined, listPrivateObjectIds: async () => [] } as unknown as Parameters<
      typeof createRouter
    >[0]["authClient"],
    logger: createMockRpcContext().logger,
    cache: {
      invalidateForMutation: async () => {},
      wrapIncident: (_id: string, load: () => Promise<unknown>) => load(),
    } as unknown as Parameters<typeof createRouter>[0]["cache"],
    problemLinks: links.handle,
  });
  return { router, links, createIncident, addUpdate, broadcast };
}

/** A global incident responder and manager (the access middleware lets it in). */
function responder(): RpcContext {
  return createMockRpcContext({
    pluginMetadata: testPluginMetadata({ pluginId: "incident" }),
    user: {
      type: "user",
      id: "u1",
      accessRules: [
        incidentAccess.incident.read.qualifiedId,
        incidentAccess.incident.operate.qualifiedId,
        incidentAccess.incident.manage.qualifiedId,
      ],
    },
  });
}

const createInput = {
  title: "Payments degraded",
  severity: "major" as const,
  systemIds: ["sys-1"],
};

describe("createIncident fromProblemIds", () => {
  it("refuses BEFORE creating anything when the caller cannot read a problem", async () => {
    const { router, createIncident, links } = buildRouter({ readable: ["p1"] });
    await expect(
      call(router.createIncident, { ...createInput, fromProblemIds: ["p1", "p2"] }, { context: responder() }),
    ).rejects.toThrow(/p2/);
    expect(createIncident).not.toHaveBeenCalled();
    expect(links.link).not.toHaveBeenCalled();
  });

  it("links the problems and names them ONLY in an internal update", async () => {
    const { router, createIncident, addUpdate, links } = buildRouter({ readable: ["p1"] });
    const created = await call(
      router.createIncident,
      { ...createInput, fromProblemIds: ["p1"] },
      { context: responder() },
    );
    // The service never sees the problem ids (nothing problem-specific in the row).
    expect(createIncident.mock.calls[0]?.[0]).not.toHaveProperty("fromProblemIds");
    expect(links.link).toHaveBeenCalledWith({
      problemId: "p1",
      objectId: created.id,
      label: "INC-7 Payments degraded",
    });
    expect(addUpdate).toHaveBeenCalledTimes(1);
    const [update, userId] = addUpdate.mock.calls[0] ?? [];
    expect(update?.visibility).toBe("internal");
    expect(update?.message).toContain("[HTTP check api-latency failing (p1)](/problems/p1)");
    expect(userId).toBe("u1");
  });

  it("without fromProblemIds touches no problem", async () => {
    const { router, addUpdate, links } = buildRouter({ readable: [] });
    await call(router.createIncident, createInput, { context: responder() });
    expect(links.link).not.toHaveBeenCalled();
    expect(addUpdate).not.toHaveBeenCalled();
  });
});

describe("linkProblems / unlinkProblem", () => {
  it("links only problems not linked yet, with one internal update", async () => {
    const { router, addUpdate, links } = buildRouter({ readable: ["p1", "p2"] });
    expect(
      await call(router.linkProblems, { incidentId: "inc-1", problemIds: ["p1"] }, { context: responder() }),
    ).toEqual({ linked: 1 });
    expect(
      await call(router.linkProblems, { incidentId: "inc-1", problemIds: ["p1", "p2"] }, { context: responder() }),
    ).toEqual({ linked: 1 });
    expect(
      await call(router.linkProblems, { incidentId: "inc-1", problemIds: ["p2"] }, { context: responder() }),
    ).toEqual({ linked: 0 });
    expect(links.link).toHaveBeenCalledTimes(2);
    expect(addUpdate).toHaveBeenCalledTimes(2);
    expect(addUpdate.mock.calls[1]?.[0].message).toContain("/problems/p2");
    expect(addUpdate.mock.calls[1]?.[0].message).not.toContain("/problems/p1");
  });

  it("refuses an unreadable problem and links nothing", async () => {
    const { router, links } = buildRouter({ readable: ["p1"] });
    await expect(
      call(router.linkProblems, { incidentId: "inc-1", problemIds: ["p1", "secret"] }, { context: responder() }),
    ).rejects.toThrow(/secret/);
    expect(links.link).not.toHaveBeenCalled();
  });

  it("is NOT_FOUND for a missing incident", async () => {
    const { router } = buildRouter({ readable: ["p1"] });
    await expect(
      call(router.linkProblems, { incidentId: "inc-missing", problemIds: ["p1"] }, { context: responder() }),
    ).rejects.toThrow(/not found/i);
  });

  it("unlinks a linked problem; an unlinked one reports false", async () => {
    const { router, links } = buildRouter({ readable: ["p1"] });
    expect(
      await call(router.unlinkProblem, { incidentId: "inc-1", problemId: "p1" }, { context: responder() }),
    ).toEqual({ success: false });
    await call(router.linkProblems, { incidentId: "inc-1", problemIds: ["p1"] }, { context: responder() });
    expect(
      await call(router.unlinkProblem, { incidentId: "inc-1", problemId: "p1" }, { context: responder() }),
    ).toEqual({ success: true });
    expect(links.unlink).toHaveBeenCalledWith({ problemId: "p1", objectId: "inc-1" });
  });

  it("deleting an incident removes its problem links", async () => {
    const { router, links } = buildRouter({ readable: ["p1"] });
    await call(router.deleteIncident, { id: "inc-1" }, { context: responder() });
    expect(links.deleteForObject).toHaveBeenCalledWith({ objectId: "inc-1" });
  });
});
