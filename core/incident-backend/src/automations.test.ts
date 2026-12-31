/**
 * Behavior tests for the incident automation actions. Triggers don't
 * need their own tests — they're plain shape declarations against the
 * existing hooks (`incidentHooks`) and the registry tests in
 * `core/automation-backend` cover registration validity.
 */
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import { describe, it, expect, mock } from "bun:test";
import type { RpcClient } from "@checkstack/backend-api";
import { deriveEntityTriggerEvents } from "@checkstack/automation-backend-api";
import { type EntityChanged } from "@checkstack/automation-common";
import { SYSTEM_ACTOR, toJsonSchema } from "@checkstack/common";
import { createMockLogger, createMockRpcClient, stubRpcClient } from "@checkstack/test-utils-backend";

import {
  createIncidentActions,
  incidentArtifactType,
  incidentTriggers,
} from "./automations";
import { incidentHooks, incidentResourceTypes } from "@checkstack/incident-common";
import type { IncidentService } from "./service";

/** The `{ id, payload }` of every hook an action emitted, in order. */
function emittedHooks(emit: { mock: { calls: unknown[][] } }): Array<{
  id: string;
  payload: Record<string, unknown>;
}> {
  return emit.mock.calls.map((args) => {
    const emitted = args[0] as {
      hook: { id: string };
      payload: Record<string, unknown>;
    };
    return { id: emitted.hook.id, payload: emitted.payload };
  });
}

/** The transaction handle the stubbed service hands its `inTransaction` hook. */
const TX = { execute: async () => {} };

type HookOptions = {
  inTransaction?: (args: {
    tx: typeof TX;
    incident: {
      id: string;
      status: "investigating" | "monitoring" | "resolved";
      severity: "critical";
      systemIds: string[];
    };
  }) => Promise<void>;
};

/** What the real service does last in a write: run the hook on its tx. */
const runHook = async (
  options: HookOptions | undefined,
  incident: Parameters<NonNullable<HookOptions["inTransaction"]>>[0]["incident"],
) => options?.inTransaction?.({ tx: TX, incident });

const hookArg = expect.objectContaining({ inTransaction: expect.any(Function) });

/** The trigger ids an `incident` change fires (as Stage-1 routing derives them). */
const deriveIncidentTriggerEvents = (changed: EntityChanged) =>
  deriveEntityTriggerEvents({
    pluginId: "incident",
    triggers: incidentTriggers,
    changed,
  });


/**
 * A default existing incident the stubbed `getIncident` returns. The
 * status-flipping actions (resolve / add_update / update_status) now route
 * through the reactive entity, which re-reads post-write state via
 * `getIncident`, so the stub must answer it.
 */
const DEFAULT_INCIDENT = {
  id: "INC-1",
  status: "investigating" as const,
  severity: "critical" as const,
  systemIds: ["sys-1"],
};

const makeServiceStub = (overrides: Partial<IncidentService> = {}) =>
  ({
    createIncident: mock(),
    resolveIncident: mock(),
    addUpdate: mock(),
    getIncident: mock(async () => DEFAULT_INCIDENT),
    ...overrides,
  }) as unknown as IncidentService;

const logger = createMockLogger();

const actionContext = {
  runAsAccess: fakeRunAsAccess(),
  consumedArtifacts: {},
  runId: "run-1",
  automationId: "auto-1",
  contextKey: "INC-1",
  logger,
  getService: async <T,>(): Promise<T> => {
    throw new Error("not used");
  },
  rpcClient: createMockRpcClient(),
};

describe("incident automation actions", () => {
  describe("incident.create", () => {
    it("calls service.createIncident with the config payload", async () => {
      const created = {
        id: "INC-1",
        status: "investigating",
        severity: "critical",
        systemIds: ["sys-1"],
      };
      const service = makeServiceStub({
        createIncident: mock(
          async () => created,
        ) as unknown as IncidentService["createIncident"],
      });
      const [createAction] = createIncidentActions({ service });
      const result = await createAction.execute({
        ...actionContext,
        config: {
          title: "DB down",
          severity: "critical",
          systemIds: ["sys-1"],
          suppressNotifications: false,
        } as never,
      });
      expect(result.ok).toBe(true);
      expect((result.artifact as { incidentId: string }).incidentId).toBe(
        "INC-1",
      );
      // The action now reserves an id up front and passes it (with no user)
      // so the reactive `incident` entity can key on it and snapshot a null
      // `prev` before the insert (§10.1).
      expect(service.createIncident).toHaveBeenCalledWith(
        {
          title: "DB down",
          description: undefined,
          severity: "critical",
          systemIds: ["sys-1"],
          initialMessage: undefined,
          suppressNotifications: false,
        },
        undefined,
        expect.any(String),
        hookArg,
      );
    });

    it("dedupe_open_for_system reuses an existing open incident on the system", async () => {
      const existing = {
        id: "INC-OPEN",
        status: "investigating",
        severity: "critical",
        systemIds: ["sys-1"],
      };
      const service = makeServiceStub({
        // The action now delegates the dedup-serialized find-then-create to
        // the service (which wraps it in an advisory lock).
        createIncidentDedupedForSystem: mock(async () => ({
          incident: existing,
          reused: true,
        })) as unknown as IncidentService["createIncidentDedupedForSystem"],
        createIncident: mock() as unknown as IncidentService["createIncident"],
      });
      const [createAction] = createIncidentActions({ service });
      const result = await createAction.execute({
        ...actionContext,
        config: {
          title: "DB down",
          severity: "critical",
          systemIds: ["sys-1"],
          suppressNotifications: false,
          dedupe_open_for_system: true,
        } as never,
      });
      expect(result.ok).toBe(true);
      expect((result.artifact as { incidentId: string }).incidentId).toBe(
        "INC-OPEN",
      );
      // Reused via the dedup method — no direct createIncident call.
      expect(service.createIncident).not.toHaveBeenCalled();
      expect(service.createIncidentDedupedForSystem).toHaveBeenCalledTimes(1);
    });

    it("dedupe_open_for_system creates when no open incident exists", async () => {
      const created = {
        id: "INC-NEW",
        status: "investigating",
        severity: "critical",
        systemIds: ["sys-1"],
      };
      const service = makeServiceStub({
        createIncidentDedupedForSystem: mock(async () => ({
          incident: created,
          reused: false,
        })) as unknown as IncidentService["createIncidentDedupedForSystem"],
      });
      const [createAction] = createIncidentActions({ service });
      const result = await createAction.execute({
        ...actionContext,
        config: {
          title: "DB down",
          severity: "critical",
          systemIds: ["sys-1"],
          suppressNotifications: false,
          dedupe_open_for_system: true,
        } as never,
      });
      expect((result.artifact as { incidentId: string }).incidentId).toBe(
        "INC-NEW",
      );
      expect(service.createIncidentDedupedForSystem).toHaveBeenCalledTimes(1);
    });

    it("without the flag always creates (no dedup lookup)", async () => {
      const service = makeServiceStub({
        findActiveIncidentForSystem: mock(
          async () => ({
            id: "INC-OPEN",
            status: "investigating",
            severity: "critical",
            systemIds: ["sys-1"],
          }),
        ) as unknown as IncidentService["findActiveIncidentForSystem"],
        createIncident: mock(
          async () => ({
            id: "INC-NEW",
            status: "investigating",
            severity: "critical",
            systemIds: ["sys-1"],
          }),
        ) as unknown as IncidentService["createIncident"],
      });
      const [createAction] = createIncidentActions({ service });
      const result = await createAction.execute({
        ...actionContext,
        config: {
          title: "DB down",
          severity: "critical",
          systemIds: ["sys-1"],
          suppressNotifications: false,
          // dedupe_open_for_system omitted (defaults false)
        } as never,
      });
      expect((result.artifact as { incidentId: string }).incidentId).toBe(
        "INC-NEW",
      );
      expect(service.findActiveIncidentForSystem).not.toHaveBeenCalled();
    });

    // 6(a): an action-created incident is now reactive — the create runs
    // through `handle.mutate`, so the deriver fires `incident.created`.
    it("drives the create through handle.mutate (action-created incident is reactive)", async () => {
      const created = {
        id: "INC-NEW",
        status: "investigating" as const,
        severity: "critical" as const,
        systemIds: ["sys-1"],
      };
      const service = makeServiceStub({
        createIncident: mock(
          async () => created,
        ) as unknown as IncidentService["createIncident"],
      });
      const mutate = mock(
        async (input: { id: string; apply: () => Promise<unknown> }) =>
          input.apply(),
      );
      const handle = { kind: "incident", mutate } as never;
      const [createAction] = createIncidentActions({
        service,
        getIncidentEntity: () => handle,
      });
      await createAction.execute({
        ...actionContext,
        config: {
          title: "DB down",
          severity: "critical",
          systemIds: ["sys-1"],
          suppressNotifications: false,
        } as never,
      });
      // The create was routed through the entity handle (reactive), keyed on
      // the reserved id passed to the service create.
      expect(mutate).toHaveBeenCalledTimes(1);
      const mutateArg = mutate.mock.calls[0]![0] as { id: string };
      expect(service.createIncident).toHaveBeenCalledWith(
        expect.anything(),
        undefined,
        mutateArg.id,
        hookArg,
      );
    });

    it("dedupe reuse drives NO handle.mutate (no duplicate incident.created)", async () => {
      const existing = {
        id: "INC-OPEN",
        status: "investigating" as const,
        severity: "critical" as const,
        systemIds: ["sys-1"],
      };
      const service = makeServiceStub({
        createIncidentDedupedForSystem: mock(async () => ({
          incident: existing,
          reused: true,
        })) as unknown as IncidentService["createIncidentDedupedForSystem"],
      });
      const mutate = mock(
        async (input: { id: string; apply: () => Promise<unknown> }) =>
          input.apply(),
      );
      const handle = { kind: "incident", mutate } as never;
      const [createAction] = createIncidentActions({
        service,
        getIncidentEntity: () => handle,
      });
      await createAction.execute({
        ...actionContext,
        config: {
          title: "DB down",
          severity: "critical",
          systemIds: ["sys-1"],
          suppressNotifications: false,
          dedupe_open_for_system: true,
        } as never,
      });
      // A reused incident is unchanged → no entity write at all.
      expect(mutate).not.toHaveBeenCalled();
    });
  });

  describe("incident.resolve", () => {
    it("returns failure when the incident doesn't exist", async () => {
      const service = makeServiceStub({
        // The existence guard (re-read before the driven write) sees no row.
        getIncident: mock(
          async () => undefined,
        ) as unknown as IncidentService["getIncident"],
        resolveIncident: mock(
          async () => undefined,
        ) as unknown as IncidentService["resolveIncident"],
      });
      const actions = createIncidentActions({ service });
      const resolveAction = actions[1];
      const result = await resolveAction.execute({
        ...actionContext,
        config: { incidentId: "missing" } as never,
      });
      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/no longer exists/);
      // Guard short-circuits before attempting the resolve.
      expect(service.resolveIncident).not.toHaveBeenCalled();
    });

    it("calls service.resolveIncident on the happy path", async () => {
      const resolved = {
        id: "INC-1",
        status: "resolved",
        severity: "critical",
        systemIds: ["sys-1"],
      };
      const service = makeServiceStub({
        resolveIncident: mock(
          async () => ({ incident: resolved, resolved: true }),
        ) as unknown as IncidentService["resolveIncident"],
      });
      const actions = createIncidentActions({ service });
      const resolveAction = actions[1];
      const result = await resolveAction.execute({
        ...actionContext,
        config: { incidentId: "INC-1", message: "Fixed" } as never,
      });
      expect(result.ok).toBe(true);
      expect(service.resolveIncident).toHaveBeenCalledWith(
        "INC-1",
        "Fixed",
        undefined,
        hookArg,
      );
    });

    // SLO-1 regression: an automation-driven resolve mutates the incident WITHOUT
    // going through the RPC router, so it must emit the lifecycle hooks itself
    // - otherwise an override-bearing incident resolved by an automation never
    // triggers SLO downtime reconciliation and its incident-sourced event
    // leaks open.
    it("emits core.resource.updated and incident.incident.resolved on an automation resolve (SLO downtime reconcile)", async () => {
      const resolved = {
        id: "INC-1",
        status: "resolved",
        severity: "critical",
        systemIds: ["sys-1", "sys-2"],
      };
      const service = makeServiceStub({
        resolveIncident: mock(
          async (
            _id: string,
            _message: string | undefined,
            _userId: string | undefined,
            options: HookOptions | undefined,
          ) => {
            await runHook(options, resolved as never);
            return { incident: resolved, resolved: true };
          },
        ) as unknown as IncidentService["resolveIncident"],
      });
      const emit = mock(async () => {});
      const eventBus = { emit } as unknown as Parameters<
        typeof createIncidentActions
      >[0]["eventBus"];
      const resolveAction = createIncidentActions({ service, eventBus })[1];

      await resolveAction.execute({
        ...actionContext,
        config: { incidentId: "INC-1", message: "Fixed" } as never,
      });

      const emitted = emittedHooks(emit);
      // Recorded through the resolve's own transaction.
      expect(
        (emit.mock.calls as unknown[][]).every(
          (args) => (args[0] as { tx?: unknown }).tx === TX,
        ),
      ).toBe(true);
      expect(emitted.map((h) => h.id)).toEqual([
        "core.resource.updated",
        "incident.incident.resolved",
      ]);
      expect(emitted[0]!.payload).toEqual({
        resourceType: incidentResourceTypes.incident,
        ids: ["INC-1"],
        changedFields: ["status", "systemIds", "updates"],
      });
      expect(incidentHooks.resolved.payload.parse(emitted[1]!.payload)).toEqual({
        incidentId: "INC-1",
        systemIds: ["sys-1", "sys-2"],
        status: "resolved",
        severity: "critical",
      });
    });

    it("emits incident.incident.resolved on an automation update_status to resolved", async () => {
      const update = {
        id: "upd-3",
        incidentId: "INC-1",
        message: "Status changed to resolved",
        createdAt: new Date(),
      };
      const getIncident = mock()
        .mockResolvedValueOnce(DEFAULT_INCIDENT)
        .mockResolvedValue({ ...DEFAULT_INCIDENT, status: "resolved" });
      const service = makeServiceStub({
        getIncident: getIncident as unknown as IncidentService["getIncident"],
        addUpdate: mock(
          async (
            _input: unknown,
            _userId: string | undefined,
            options: HookOptions | undefined,
          ) => {
            await runHook(options, { ...DEFAULT_INCIDENT, status: "resolved" });
            return update;
          },
        ) as unknown as IncidentService["addUpdate"],
      });
      const emit = mock(async () => {});
      const eventBus = { emit } as unknown as Parameters<
        typeof createIncidentActions
      >[0]["eventBus"];
      const updateStatusAction = createIncidentActions({ service, eventBus })[3];

      await updateStatusAction.execute({
        ...actionContext,
        config: { incidentId: "INC-1", status: "resolved" } as never,
      });

      const emitted = emittedHooks(emit);
      expect(emitted.map((h) => h.id)).toEqual([
        "core.resource.updated",
        "incident.incident.resolved",
      ]);
      expect(emitted[0]!.payload.changedFields).toEqual(["status", "updates"]);
      expect(emitted[1]!.payload.systemIds).toEqual(["sys-1"]);
    });

    it("emits incident.incident.updated (updates, status) on an add_update that moves the status", async () => {
      const getIncident = mock()
        .mockResolvedValueOnce(DEFAULT_INCIDENT)
        .mockResolvedValue({ ...DEFAULT_INCIDENT, status: "monitoring" });
      const service = makeServiceStub({
        getIncident: getIncident as unknown as IncidentService["getIncident"],
        addUpdate: mock(
          async (
            _input: unknown,
            _userId: string | undefined,
            options: HookOptions | undefined,
          ) => {
            await runHook(options, { ...DEFAULT_INCIDENT, status: "monitoring" });
            return { id: "upd-4" };
          },
        ) as unknown as IncidentService["addUpdate"],
      });
      const emit = mock(async () => {});
      const eventBus = { emit } as unknown as Parameters<
        typeof createIncidentActions
      >[0]["eventBus"];
      const addUpdateAction = createIncidentActions({ service, eventBus })[2];

      await addUpdateAction.execute({
        ...actionContext,
        config: {
          incidentId: "INC-1",
          message: "Watching",
          statusChange: "monitoring",
        } as never,
      });

      const emitted = emittedHooks(emit);
      expect(emitted.map((h) => h.id)).toEqual([
        "core.resource.updated",
        "incident.incident.updated",
      ]);
      expect(emitted[1]!.payload.changedFields).toEqual(["status", "updates"]);
    });

    it("emits core.resource.created and incident.incident.created on a created incident, and nothing when the dedupe reuses one", async () => {
      const created = {
        id: "INC-NEW",
        status: "investigating",
        severity: "critical",
        systemIds: ["sys-1"],
      };
      const emit = mock(async () => {});
      const eventBus = { emit } as unknown as Parameters<
        typeof createIncidentActions
      >[0]["eventBus"];
      const config = {
        title: "DB down",
        severity: "critical",
        systemIds: ["sys-1"],
        suppressNotifications: false,
      } as never;

      const plain = makeServiceStub({
        createIncident: mock(
          async (
            _input: unknown,
            _userId: unknown,
            _id: unknown,
            options: HookOptions | undefined,
          ) => {
            await runHook(options, created as never);
            return created;
          },
        ) as unknown as IncidentService["createIncident"],
      });
      await createIncidentActions({ service: plain, eventBus })[0].execute({
        ...actionContext,
        config,
      });
      expect(emittedHooks(emit).map((h) => h.id)).toEqual([
        "core.resource.created",
        "incident.incident.created",
      ]);

      emit.mockClear();
      const reuse = makeServiceStub({
        createIncidentDedupedForSystem: mock(async () => ({
          incident: created,
          reused: true,
        })) as unknown as IncidentService["createIncidentDedupedForSystem"],
      });
      await createIncidentActions({ service: reuse, eventBus })[0].execute({
        ...actionContext,
        config: { ...(config as object), dedupe_open_for_system: true } as never,
      });
      expect(emit).not.toHaveBeenCalled();
    });

    it("a dedupe that creates records the event through the create's tx (6th arg), a reuse never runs it", async () => {
      const created = {
        id: "INC-NEW",
        status: "investigating" as const,
        severity: "critical" as const,
        systemIds: ["sys-1"],
      };
      const emit = mock(async () => {});
      const eventBus = { emit } as unknown as Parameters<
        typeof createIncidentActions
      >[0]["eventBus"];
      const dedupe = mock(
        async (
          _input: unknown,
          _systemId: unknown,
          _userId: unknown,
          _newId: unknown,
          _onCreate: unknown,
          options: HookOptions | undefined,
        ) => {
          await runHook(options, created);
          return { incident: created, reused: false };
        },
      );
      const service = makeServiceStub({
        createIncidentDedupedForSystem:
          dedupe as unknown as IncidentService["createIncidentDedupedForSystem"],
      });
      await createIncidentActions({ service, eventBus })[0].execute({
        ...actionContext,
        config: {
          title: "DB down",
          severity: "critical",
          systemIds: ["sys-1"],
          suppressNotifications: false,
          dedupe_open_for_system: true,
        } as never,
      });
      expect(emittedHooks(emit).map((h) => h.id)).toEqual([
        "core.resource.created",
        "incident.incident.created",
      ]);
      expect(
        (emit.mock.calls as unknown[][]).every(
          (args) => (args[0] as { tx?: unknown }).tx === TX,
        ),
      ).toBe(true);
    });

    it("emits nothing when the write throws", async () => {
      const service = makeServiceStub({
        createIncident: mock(async () => {
          throw new Error("db exploded");
        }) as unknown as IncidentService["createIncident"],
      });
      const emit = mock(async () => {});
      const eventBus = { emit } as unknown as Parameters<
        typeof createIncidentActions
      >[0]["eventBus"];
      await expect(
        createIncidentActions({ service, eventBus })[0].execute({
          ...actionContext,
          config: {
            title: "DB down",
            severity: "critical",
            systemIds: ["sys-1"],
            suppressNotifications: false,
          } as never,
        }),
      ).rejects.toThrow();
      expect(emit).not.toHaveBeenCalled();
    });

    // 6(b) regression: an action-driven resolve must route through the reactive
    // entity (like the RPC router) so it appends an `entity_transitions` row,
    // emits `ENTITY_CHANGED` (waking `wait_until`), and fires the
    // `incident.resolved` deriver — not call the service directly.
    it("routes the resolve through handle.mutate (transition + incident.resolved deriver)", async () => {
      const resolved = {
        id: "INC-1",
        status: "resolved" as const,
        severity: "critical" as const,
        systemIds: ["sys-1"],
      };
      const service = makeServiceStub({
        // `prev` (before resolve) for the deriver assertion below.
        getIncident: mock(async () => ({
          id: "INC-1",
          status: "investigating" as const,
          severity: "critical" as const,
          systemIds: ["sys-1"],
        })) as unknown as IncidentService["getIncident"],
        resolveIncident: mock(
          async () => ({ incident: resolved, resolved: true }),
        ) as unknown as IncidentService["resolveIncident"],
      });
      const mutate = mock(
        async (input: {
          id: string;
          opts?: { runId?: string };
          apply: () => Promise<unknown>;
        }) => input.apply(),
      );
      const handle = { kind: "incident", mutate } as never;
      const resolveAction = createIncidentActions({
        service,
        getIncidentEntity: () => handle,
      })[1];

      const result = await resolveAction.execute({
        ...actionContext,
        config: { incidentId: "INC-1", message: "Fixed" } as never,
      });

      expect(result.ok).toBe(true);
      // The write was driven through the entity handle, keyed on the incident
      // id, with the dispatch `runId` for secret masking.
      expect(mutate).toHaveBeenCalledTimes(1);
      const mutateArg = mutate.mock.calls[0]![0] as {
        id: string;
        opts?: { runId?: string };
      };
      expect(mutateArg.id).toBe("INC-1");
      expect(mutateArg.opts?.runId).toBe("run-1");

      // The post-write reactive state is `resolved` — feeding the prev→next
      // change through the deriver fires `incident.resolved` (the wake/route).
      const events = deriveIncidentTriggerEvents({
        kind: "incident",
        id: "INC-1",
        prev: { status: "investigating", severity: "critical", systemIds: ["sys-1"] },
        next: { status: "resolved", severity: "critical", systemIds: ["sys-1"] },
        delta: { status: "resolved" },
        changedFields: ["status"],
        actor: SYSTEM_ACTOR,
        occurredAt: new Date().toISOString(),
      });
      expect(events).toEqual(["incident.resolved"]);
    });
  });

  describe("incident.add_update", () => {
    it("forwards message + statusChange to service.addUpdate", async () => {
      const update = {
        id: "upd-1",
        incidentId: "INC-1",
        message: "msg",
        createdAt: new Date(),
      };
      const service = makeServiceStub({
        addUpdate: mock(
          async () => update,
        ) as unknown as IncidentService["addUpdate"],
      });
      const actions = createIncidentActions({ service });
      const addUpdateAction = actions[2];
      const result = await addUpdateAction.execute({
        ...actionContext,
        config: {
          incidentId: "INC-1",
          message: "Investigating",
          statusChange: "identified",
        } as never,
      });
      expect(result.ok).toBe(true);
      expect(service.addUpdate).toHaveBeenCalledWith(
        {
          incidentId: "INC-1",
          message: "Investigating",
          statusChange: "identified",
        },
        undefined,
        hookArg,
      );
    });
  });

  describe("incident.update_status", () => {
    it("delegates to addUpdate with a generated audit message", async () => {
      const update = {
        id: "upd-2",
        incidentId: "INC-1",
        message: "Status changed to monitoring",
        createdAt: new Date(),
      };
      const service = makeServiceStub({
        addUpdate: mock(
          async () => update,
        ) as unknown as IncidentService["addUpdate"],
      });
      const actions = createIncidentActions({ service });
      const updateStatusAction = actions[3];
      const result = await updateStatusAction.execute({
        ...actionContext,
        config: { incidentId: "INC-1", status: "monitoring" } as never,
      });
      expect(result.ok).toBe(true);
      expect(service.addUpdate).toHaveBeenCalledWith(
        {
          incidentId: "INC-1",
          message: "Status changed to monitoring",
          statusChange: "monitoring",
        },
        undefined,
        hookArg,
      );
    });
  });

  describe("incident artifact (produces / consumes)", () => {
    it("incident.create declares produces: incident", () => {
      const [createAction] = createIncidentActions({
        service: makeServiceStub(),
      });
      expect(createAction.produces).toBe(incidentArtifactType);
    });

    it("incident.resolve consumes the upstream incident artifact when incidentId is omitted", async () => {
      const resolved = {
        id: "INC-9",
        status: "resolved",
        severity: "critical",
        systemIds: ["sys-1"],
      };
      const service = makeServiceStub({
        resolveIncident: mock(
          async () => ({ incident: resolved, resolved: true }),
        ) as unknown as IncidentService["resolveIncident"],
      });
      const resolveAction = createIncidentActions({ service })[1];
      expect(resolveAction.consumes).toEqual([incidentArtifactType]);

      const result = await resolveAction.execute({
        ...actionContext,
        // No incidentId in config — falls back to the consumed artifact.
        config: { message: "recovered" } as never,
        consumedArtifacts: {
          incident: {
            incidentId: "INC-9",
            status: "investigating",
            severity: "critical",
            systemIds: ["sys-1"],
          },
        },
      });
      expect(result.ok).toBe(true);
      expect(service.resolveIncident).toHaveBeenCalledWith(
        "INC-9",
        "recovered",
        undefined,
        hookArg,
      );
    });

    it("incident.resolve config incidentId takes priority over the artifact", async () => {
      const service = makeServiceStub({
        resolveIncident: mock(
          async () => ({
            incident: {
              id: "INC-CONFIG",
              status: "resolved",
              severity: "high",
              systemIds: [],
            },
            resolved: true,
          }),
        ) as unknown as IncidentService["resolveIncident"],
      });
      const resolveAction = createIncidentActions({ service })[1];
      await resolveAction.execute({
        ...actionContext,
        config: { incidentId: "INC-CONFIG" } as never,
        consumedArtifacts: { incident: { incidentId: "INC-ARTIFACT" } },
      });
      expect(service.resolveIncident).toHaveBeenCalledWith(
        "INC-CONFIG",
        undefined,
        undefined,
        hookArg,
      );
    });

    it("incident.resolve fails clearly when neither config nor artifact has an id", async () => {
      const service = makeServiceStub();
      const resolveAction = createIncidentActions({ service })[1];
      const result = await resolveAction.execute({
        ...actionContext,
        config: {} as never,
        consumedArtifacts: {},
      });
      expect(result.ok).toBe(false);
      expect(service.resolveIncident).not.toHaveBeenCalled();
    });
  });

  describe("dry runs", () => {
    const withTitle = { ...DEFAULT_INCIDENT, title: "DB down" };
    const catalogClient = (known: string[]) =>
      stubRpcClient({
        forPlugin: () => ({
          getSystem: async ({ systemId }: { systemId: string }) => {
            if (!known.includes(systemId)) throw new Error("not found");
            return { id: systemId };
          },
        }),
      });
    const find = (service: IncidentService, id: string) => {
      const action = createIncidentActions({ service }).find((a) => a.id === id)!;
      expect(typeof action.dryRun).toBe("function");
      return action;
    };

    it("create reports the incident it would open and writes nothing", async () => {
      const service = makeServiceStub();
      const result = await find(service, "create").dryRun!({
        ...actionContext,
        rpcClient: catalogClient(["sys-1"]),
        config: {
          title: "DB down",
          severity: "critical",
          systemIds: ["sys-1"],
          suppressNotifications: false,
          dedupe_open_for_system: false,
        } as never,
      });
      expect(result.ok).toBe(true);
      expect(result.dryRun?.summary).toContain("DB down");
      expect(result.dryRun?.payload).toMatchObject({
        reuse: false,
        incident: { title: "DB down", severity: "critical", systemIds: ["sys-1"] },
      });
      expect(service.createIncident).not.toHaveBeenCalled();
    });

    it("create reports every unknown system at once", async () => {
      const service = makeServiceStub();
      const result = await find(service, "create").dryRun!({
        ...actionContext,
        rpcClient: catalogClient([]),
        config: {
          title: "x",
          severity: "minor",
          systemIds: ["a", "b"],
          dedupe_open_for_system: false,
        } as never,
      });
      expect(result.ok).toBe(false);
      // Said once, however many are missing, and without an id.
      expect(result.error).toContain("One of the chosen systems was not found");
      expect(service.createIncident).not.toHaveBeenCalled();
    });

    it("create with dedupe reports the incident it would reuse", async () => {
      const service = makeServiceStub({
        findActiveIncidentForSystem: mock(async () => DEFAULT_INCIDENT),
      } as never);
      const result = await find(service, "create").dryRun!({
        ...actionContext,
        rpcClient: catalogClient(["sys-1"]),
        config: {
          title: "x",
          severity: "minor",
          systemIds: ["sys-1"],
          dedupe_open_for_system: true,
        } as never,
      });
      expect(result.dryRun?.summary).toContain("reuse");
      expect(service.createIncident).not.toHaveBeenCalled();
    });

    it("resolve reports the status change and does not resolve", async () => {
      const service = makeServiceStub({ getIncident: mock(async () => withTitle) } as never);
      const result = await find(service, "resolve").dryRun!({
        ...actionContext,
        config: { incidentId: "INC-1" } as never,
      });
      expect(result.dryRun?.payload).toMatchObject({
        before: { status: "investigating" },
        after: { status: "resolved" },
      });
      expect(service.resolveIncident).not.toHaveBeenCalled();
    });

    it("resolve reports a missing target and a missing incident", async () => {
      const missing = makeServiceStub({ getIncident: mock(async () => undefined) } as never);
      const noTarget = await find(missing, "resolve").dryRun!({
        ...actionContext,
        config: {} as never,
      });
      expect(noTarget.error).toContain("No incidentId given");
      const notFound = await find(missing, "resolve").dryRun!({
        ...actionContext,
        config: { incidentId: "INC-9" } as never,
      });
      expect(notFound.error).toContain("This incident no longer exists.");
      expect(missing.resolveIncident).not.toHaveBeenCalled();
    });

    it("add_update uses the upstream incident artifact and posts nothing", async () => {
      const service = makeServiceStub({ getIncident: mock(async () => withTitle) } as never);
      const result = await find(service, "add_update").dryRun!({
        ...actionContext,
        consumedArtifacts: {
          incident: {
            incidentId: "INC-1",
            status: "investigating",
            severity: "major",
            systemIds: ["sys-1"],
          },
        },
        config: { message: "Looking", statusChange: "identified" } as never,
      });
      expect(result.dryRun?.payload).toMatchObject({
        incidentId: "INC-1",
        message: "Looking",
        after: { status: "identified" },
      });
      expect(service.addUpdate).not.toHaveBeenCalled();
    });

    it("update_status shows the default audit message and posts nothing", async () => {
      const service = makeServiceStub({ getIncident: mock(async () => withTitle) } as never);
      const result = await find(service, "update_status").dryRun!({
        ...actionContext,
        config: { incidentId: "INC-1", status: "monitoring" } as never,
      });
      expect(result.dryRun?.payload).toMatchObject({
        message: "Status changed to monitoring",
        before: { status: "investigating" },
        after: { status: "monitoring" },
      });
      expect(service.addUpdate).not.toHaveBeenCalled();
    });
  });
});


/**
 * The fields of an action's served config JSON Schema that carry no `x-help`
 * with a summary. The form and AI agents both read the served schema.
 */
function fieldsWithoutHelp({
  schema,
  fields,
}: {
  schema: unknown;
  fields: string[];
}): string[] {
  const json = toJsonSchema(schema as never) as {
    properties: Record<string, Record<string, unknown>>;
  };
  return fields.filter((field) => {
    const help = json.properties[field]?.["x-help"] as
      | { summary?: unknown }
      | undefined;
    return typeof help?.summary !== "string" || help.summary.length === 0;
  });
}

describe("incident actions config field help", () => {
  it("serves x-help in the config JSON Schema for fields that need explaining", () => {
    const [create, resolve, addUpdate, updateStatus] = createIncidentActions({} as never);
    const cases = [
      { schema: create!.config.schema, fields: ["title", "severity", "systemIds", "initialMessage", "suppressNotifications", "dedupe_open_for_system"] },
      { schema: resolve!.config.schema, fields: ["incidentId", "message"] },
      { schema: addUpdate!.config.schema, fields: ["incidentId", "message", "statusChange"] },
      { schema: updateStatus!.config.schema, fields: ["incidentId", "status"] },
    ];
    for (const { schema, fields } of cases) {
      expect(fieldsWithoutHelp({ schema, fields })).toEqual([]);
    }
  });
});
