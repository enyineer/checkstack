/**
 * What an automation may learn is what its service account may read: events,
 * live state, and nothing at all once the account is gone.
 */
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  AutomationDefinitionSchema,
  entityRef,
  type EntityChanged,
} from "@checkstack/automation-common";
import {
  defineTrigger,
  type DefinedTrigger,
  type RunAsAccess,
} from "@checkstack/automation-backend-api";
import {
  defineAccessRule,
  defineHook,
  SYSTEM_ACTOR,
  testPluginMetadata,
} from "@checkstack/common";
import { createActionRegistry } from "../action-registry";
import type { AutomationStore } from "../automation-store";
import { createTriggerRegistry } from "../trigger-registry";
import { dispatchTrigger, resumeRun } from "./engine";
import { fireDwell } from "./dwell";
import {
  createRunAsAccessResolver,
  eventReadProblems,
  RUN_AS_DELETED_ERROR,
  RUN_AS_UNSET_ERROR,
  systemRule,
  triggerReadRequirements,
} from "./run-as";
import { fakeRunAsAccess } from "@checkstack/automation-backend-api/testing";
import {
  makeDispatchDeps,
  makeRecordingAction,
  testPlugin,
} from "./test-fixtures";
import {
  handleTriggerFiring,
  startRunRespectingMode,
  startRunsForAutomationEvent,
} from "./trigger-subscriber";
import type { LoadedAutomation } from "./types";

const payloadSchema = z.object({
  systemId: entityRef("catalog.system"),
  secretDetail: z.string(),
});
const checkFailed = defineTrigger({
  id: "check_failed",
  label: "Check failed",
  description: "A check failed",
  category: "Test",
  payloadSchema,
  hook: defineHook({
    plugin: testPluginMetadata({ pluginId: "test" }),
    id: "check.failed",
    payload: payloadSchema,
  }),
  contextKey: ({ payload }) => payload.systemId,
});

const EVENT = "test.check_failed";
const PAYLOAD = { systemId: "sys-1", secretDetail: "response body" };

function storeOf(automation: LoadedAutomation): AutomationStore {
  const stored = {
    ...automation,
    description: undefined,
    managedBy: undefined,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const nope = async (): Promise<never> => {
    throw new Error("not used");
  };
  return {
    create: nope,
    update: nope,
    delete: async () => {},
    toggle: nope,
    getById: async () => stored,
    list: async () => ({ items: [], total: 0 }),
    listGroups: async () => [],
    findEnabledByTriggerEvent: async (event) =>
      automation.definition.triggers.some((t) => t.event === event)
        ? [automation]
        : [],
    listEnabled: async () => [automation],
  };
}

function setup({
  access,
  runAs = "app-1",
  trigger = checkFailed,
  definition = {},
}: {
  access: RunAsAccess | undefined | Error;
  runAs?: string | null;
  trigger?: DefinedTrigger;
  definition?: Record<string, unknown>;
}) {
  const triggers = createTriggerRegistry();
  triggers.register(trigger, testPluginMetadata({ pluginId: "test" }));
  const actions = createActionRegistry();
  const recorder = makeRecordingAction();
  actions.register(recorder.definition, testPlugin);
  const harness = makeDispatchDeps({ actions, triggers });
  harness.deps.resolveRunAsAccess = async () => {
    if (access instanceof Error) throw access;
    return access;
  };
  const automation: LoadedAutomation = {
    id: "auto-1",
    name: "Auto",
    status: "enabled",
    runAs,
    definition: AutomationDefinitionSchema.parse({
      name: "Auto",
      triggers: [{ event: EVENT }],
      actions: [{ action: "test.record", config: { value: "ran" } }],
      ...definition,
    }),
  };
  const store = storeOf(automation);
  const fire = (payload: Record<string, unknown> = PAYLOAD) =>
    handleTriggerFiring({
      deps: harness.deps,
      automationStore: store,
      qualifiedEventId: EVENT,
      triggerPayload: payload,
      actor: SYSTEM_ACTOR,
      contextKey: "sys-1",
    });
  return { ...harness, automation, store, fire, recorder };
}

const runsOf = ({ runs }: ReturnType<typeof setup>) => [...runs.runs.values()];

describe("an event reaches a run only when the service account may read it", () => {
  const reader = fakeRunAsAccess({ accessRules: ["catalog.system.read"] });
  const teamReader = fakeRunAsAccess({
    accessRules: [],
    roles: { "catalog.system:sys-1": "manage" },
  });
  const stranger = fakeRunAsAccess({
    accessRules: [],
    roles: { "catalog.system:sys-2": "manage" },
  });

  it("starts a run for a rule holder and for a team role", async () => {
    for (const access of [reader, teamReader]) {
      const world = setup({ access });
      await world.fire();
      expect(runsOf(world).map((run) => run.status)).toEqual(["success"]);
    }
  });

  it("starts and stores nothing otherwise", async () => {
    const world = setup({ access: stranger });
    await world.fire();
    expect(runsOf(world)).toEqual([]);
  });

  it("leaves a waiting run waiting", async () => {
    const world = setup({
      access: stranger,
      definition: {
        triggers: [{ event: "test.start" }],
        actions: [
          { wait_for_trigger: { event: EVENT } },
          { action: "test.record", config: { value: "resumed" } },
        ],
      },
    });
    const { runId } = await dispatchTrigger(world.deps, {
      automation: world.automation,
      triggerId: "start",
      triggerEventId: "test.start",
      payload: {},
      contextKey: "sys-1",
    });
    await world.fire();
    expect(world.runs.runs.get(runId)?.status).toBe("waiting");

    world.deps.resolveRunAsAccess = async () => reader;
    await world.fire();
    expect(world.runs.runs.get(runId)?.status).toBe("success");
  });

  it("checks again when a dwell ends", async () => {
    const world = setup({
      access: reader,
      definition: { triggers: [{ event: EVENT, for: { minutes: 5 } }] },
    });
    await world.fire();
    const [dwell] = [...world.dwells.dwells.values()];
    expect(dwell).toBeDefined();
    world.deps.resolveRunAsAccess = async () => stranger;
    await fireDwell({
      deps: world.deps,
      automationStore: world.store,
      dwell: dwell!,
      startRun: startRunRespectingMode,
    });
    expect(runsOf(world)).toEqual([]);
  });

  it("asks an entity change for what the entity declares", async () => {
    const changed: EntityChanged = {
      kind: "ticket",
      id: "t-1",
      prev: null,
      next: { open: true },
      delta: { open: true },
      changedFields: ["open"],
      actor: SYSTEM_ACTOR,
      occurredAt: new Date().toISOString(),
      changeId: "c-1",
    };
    const ticketRule = defineAccessRule({
      plugin: testPluginMetadata({ pluginId: "tickets" }),
      resource: "ticket",
      level: "read",
      label: "Ticket",
      labelPlural: "Tickets",
      description: "Read tickets",
    });
    const starts = async (access: RunAsAccess) => {
      const world = setup({ access });
      world.deps.entityReadRequirements = ({ id }) => [
        { rule: ticketRule, ids: [id] },
      ];
      await startRunsForAutomationEvent({
        deps: world.deps,
        automation: world.automation,
        eventId: EVENT,
        triggerPayload: PAYLOAD,
        actor: SYSTEM_ACTOR,
        contextKey: "t-1",
        outcomeSource: { kind: "change", changed },
      });
      return runsOf(world).length;
    };
    expect(await starts(reader)).toBe(0);
    expect(
      await starts(
        fakeRunAsAccess({ accessRules: ["catalog.system.read"], roles: { "tickets.ticket:t-1": "read" } }),
      ),
    ).toBe(1);
  });
});

/** An access whose stored roles cannot be read at the moment. */
const brokenAccess: RunAsAccess = {
  ...fakeRunAsAccess(),
  accessibleIds: async () => {
    throw new Error("auth is down");
  },
};

describe("an access read that fails", () => {
  /** Runs `attempt` while the access read fails, then again when it works. */
  async function outage({
    world,
    attempt,
    during,
  }: {
    world: ReturnType<typeof setup>;
    attempt: () => Promise<unknown>;
    during: () => void;
  }) {
    const works = world.deps.resolveRunAsAccess;
    world.deps.resolveRunAsAccess = async () => brokenAccess;
    await expect(attempt()).rejects.toThrow("auth is down");
    during();
    world.deps.resolveRunAsAccess = works;
    await attempt();
  }

  it("is thrown by the resolver, for the account and for its roles", async () => {
    const down = async () => {
      throw new Error("auth is down");
    };
    const account = {
      id: "app-1",
      name: "Runner",
      accessRules: ["*"],
      roles: [],
      teamIds: [],
    };
    await expect(
      createRunAsAccessResolver({
        auth: { enrichApplicationPrincipal: down, listAccessibleObjectIds: down },
      })?.("app-1"),
    ).rejects.toThrow("auth is down");
    const access = await createRunAsAccessResolver({
      auth: {
        enrichApplicationPrincipal: async () => account,
        listAccessibleObjectIds: down,
      },
    })?.("app-1");
    await expect(
      access?.accessibleIds({ rule: systemRule("read"), ids: ["sys-1"] }),
    ).rejects.toThrow("auth is down");
  });

  it("starts nothing, and the next delivery starts the run", async () => {
    const world = setup({ access: fakeRunAsAccess() });
    await outage({
      world,
      attempt: () => world.fire(),
      during: () => expect(runsOf(world)).toEqual([]),
    });
    expect(runsOf(world).map((run) => run.status)).toEqual(["success"]);
  });

  it("starts nothing when only the state for conditions needs it", async () => {
    // Nothing in this payload is checked, but the run reads the system's health.
    const world = setup({
      access: fakeRunAsAccess(),
      trigger: { ...checkFailed, reads: () => [] },
    });
    world.deps.healthStateProvider = { getBulkHealthState: async () => ({ states: {} }) } as never;
    await outage({
      world,
      attempt: () => world.fire(),
      during: () => expect(runsOf(world)).toEqual([]),
    });
    expect(runsOf(world)).toHaveLength(1);
  });

  it("keeps a wait, so the next delivery resumes the run", async () => {
    const world = setup({
      access: fakeRunAsAccess(),
      definition: {
        triggers: [{ event: "test.start" }],
        actions: [
          { wait_for_trigger: { event: EVENT } },
          { action: "test.record", config: { value: "resumed" } },
        ],
      },
    });
    world.deps.healthStateProvider = { getBulkHealthState: async () => ({ states: {} }) } as never;
    await dispatchTrigger(world.deps, {
      automation: world.automation,
      triggerId: "start",
      triggerEventId: "test.start",
      payload: {},
      actor: SYSTEM_ACTOR,
      contextKey: "sys-1",
    });
    const [run] = runsOf(world);
    expect(run?.status).toBe("waiting");
    const resume = async () => {
      const [lock] = await world.deps.runStore.findWaitLocksByRun(run!.id);
      await resumeRun(world.deps, {
        runId: run!.id,
        automation: world.automation,
        waitedAtPath: lock!.actionPath,
        waitLockId: lock!.id,
      });
    };
    await outage({
      world,
      attempt: resume,
      during: () =>
        expect(world.runs.runs.get(run!.id)?.status).toBe("waiting"),
    });
    expect(world.recorder.calls.map((call) => call.value)).toEqual(["resumed"]);
    expect(await world.deps.runStore.findWaitLocksByRun(run!.id)).toEqual([]);
  });

  it("keeps a dwell that is due", async () => {
    const world = setup({
      access: fakeRunAsAccess(),
      definition: { triggers: [{ event: EVENT, for: { minutes: 5 } }] },
    });
    await world.fire();
    const [armed] = world.dwells.dwells.values();
    const dwell = { ...armed!, fireAt: new Date() };
    await outage({
      world,
      attempt: () =>
        fireDwell({
          deps: world.deps,
          automationStore: world.store,
          dwell,
          startRun: startRunRespectingMode,
        }),
      during: () => {
        expect(runsOf(world)).toEqual([]);
        expect([...world.dwells.dwells.keys()]).toEqual([dwell.id]);
      },
    });
    expect(runsOf(world)).toHaveLength(1);
    expect(world.dwells.dwells.size).toBe(0);
  });
});

describe("what the account sees of an event", () => {
  const trigger = {
    ...checkFailed,
    visiblePayload: async ({
      payload,
      runAsAccess,
    }: {
      payload: unknown;
      runAsAccess: RunAsAccess;
    }) => {
      const operable = await runAsAccess.accessibleIds({
        rule: systemRule("operate"),
        ids: ["sys-1"],
      });
      return { ...PAYLOAD, ...(operable.size > 0 ? (payload as object) : { secretDetail: "" }) };
    },
  };
  const seen = async (accessRules: string[], filter?: string) => {
    const world = setup({
      access: fakeRunAsAccess({ accessRules }),
      trigger,
      definition: { triggers: [{ event: EVENT, filter }] },
    });
    await world.fire();
    return runsOf(world).map((run) => run.triggerPayload);
  };

  it("is what the trigger leaves in, for the run and for its filter", async () => {
    const filter = 'trigger.payload.secretDetail == "response body"';
    expect(await seen(["catalog.system.read"])).toEqual([
      { systemId: "sys-1", secretDetail: "" },
    ]);
    expect(await seen(["catalog.system.read"], filter)).toEqual([]);
    expect(await seen(["*"], filter)).toEqual([PAYLOAD]);
  });
});

describe("a trigger's own declarations", () => {
  const rule = defineAccessRule({
    plugin: testPluginMetadata({ pluginId: "jira" }),
    resource: "issues",
    level: "read",
    label: "Issues",
    labelPlural: "Issues",
    description: "Read issues",
  });
  const registered = (over: Partial<typeof checkFailed>) => {
    const triggers = createTriggerRegistry();
    triggers.register(
      { ...checkFailed, ...over },
      testPluginMetadata({ pluginId: "test" }),
    );
    return triggers.getTrigger(EVENT);
  };

  it("needs the rules of the payload's source", async () => {
    const trigger = registered({ requiredAccessRules: [rule] });
    const problems = (accessRules: string[]) =>
      eventReadProblems({
        deps: {},
        trigger,
        payload: PAYLOAD,
        entity: undefined,
        runAsAccess: fakeRunAsAccess({ accessRules }),
      });
    expect(await problems(["catalog.system.read"])).toHaveLength(1);
    expect(
      await problems(["catalog.system.read", "jira.issues.read"]),
    ).toEqual([]);
  });

  it("replaces the default with `reads`", () => {
    const requires = [{ rule: systemRule("read"), ids: ["a", "b"] }];
    expect(
      triggerReadRequirements({
        trigger: registered({ reads: () => requires }),
        payload: PAYLOAD,
      }),
    ).toEqual(requires);
  });
});

describe("a missing service account", () => {
  it("ends the run without the event when the account was deleted", async () => {
    const world = setup({ access: undefined });
    await world.fire();
    const [run] = runsOf(world);
    expect(run?.status).toBe("failed");
    expect(run?.errorMessage).toBe(RUN_AS_DELETED_ERROR);
    expect(run?.triggerPayload).toEqual({});
    expect(world.recorder.calls).toEqual([]);
  });

  it("does the same without an account when the event names a system", async () => {
    const world = setup({ access: undefined, runAs: null });
    await world.fire();
    const [run] = runsOf(world);
    expect(run?.errorMessage).toBe(RUN_AS_UNSET_ERROR);
    expect(run?.triggerPayload).toEqual({});
  });

  it("does not resume a waiting run after the account was deleted", async () => {
    const world = setup({
      access: fakeRunAsAccess(),
      definition: {
        actions: [
          { delay: { seconds: 300 } },
          { action: "test.record", config: { value: "resumed" } },
        ],
      },
    });
    await world.fire();
    const [run] = runsOf(world);
    expect(run?.status).toBe("waiting");
    world.deps.resolveRunAsAccess = async () => undefined;
    await resumeRun(world.deps, {
      runId: run!.id,
      automation: world.automation,
      waitedAtPath: "actions.0",
    });
    expect(world.runs.runs.get(run!.id)?.status).toBe("failed");
    expect(world.recorder.calls).toEqual([]);
  });

  it("does not take a failed lookup for a deleted account", async () => {
    const world = setup({ access: new Error("auth is down") });
    await expect(world.fire()).rejects.toThrow("auth is down");
    expect(runsOf(world)).toEqual([]);
  });
});
