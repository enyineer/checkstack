import { describe, expect, it } from "bun:test";
import type { AutomationDefinition } from "@checkstack/automation-common";
import { createOutcomeRegistry } from "./outcome-registry";
import {
  assertTargetsReadable,
  buildOutcomeChecks,
  isRecordedFiring,
  listOutcomeInfos,
} from "./router-outcomes";
import {
  healthOutcome,
  HEALTH_OUTCOME_ID,
  makeOutcomeHarness,
  outcomeAutomation,
} from "../dispatch/outcome-test-fixtures";
import { fakeReader, lookupOf, sampleCatalog } from "./fake-target-providers";
import type { EventOutcomeSpec } from "@checkstack/automation-backend-api";
import { entityKind, testPluginMetadata } from "@checkstack/common";

const incidentOpened: EventOutcomeSpec = {
  id: "incident_opened",
  shape: "event",
  domain: "incident",
  label: "Incident opened",
  entityKind: entityKind("incident"),
  targetDimensions: ["systems", "groups"],
  latestInstanceFor: async ({ systemId }) => systemId,
  matches: ({ changed }) => changed.prev === null,
  anchor: () => ({ systemIds: ["s1"] }),
};

describe("listOutcomeInfos", () => {
  const registry = () => {
    const outcomes = createOutcomeRegistry();
    outcomes.register(healthOutcome(), testPluginMetadata({ pluginId: "healthcheck" }));
    outcomes.register(incidentOpened, testPluginMetadata({ pluginId: "incident" }));
    return outcomes;
  };

  it("flags condition-only outcomes and aggregate / heldSince support", () => {
    const infos = listOutcomeInfos({
      outcomes: registry(),
      // The health outcome has no compiled trigger here: condition only.
      hasTrigger: (id) => id !== HEALTH_OUTCOME_ID,
    });
    const health = infos.find((o) => o.qualifiedId === HEALTH_OUTCOME_ID);
    const incident = infos.find((o) => o.qualifiedId === "incident.incident_opened");
    expect(health).toMatchObject({
      conditionOnly: true,
      shape: "state",
      supportsAggregate: true,
      behaviors: ["each", "first", "all"],
    });
    expect(typeof health?.supportsHeldSince).toBe("boolean");
    expect(incident).toMatchObject({
      conditionOnly: false,
      shape: "event",
      condition: false,
      supportsAggregate: false,
      supportsHeldSince: false,
      behaviors: ["each"],
    });
  });
});

describe("assertTargetsReadable", () => {
  const definition = (groups: string[]) =>
    ({
      name: "x",
      triggers: [{ event: HEALTH_OUTCOME_ID, target: { groups } }],
      conditions: [],
      actions: [],
    }) as unknown as AutomationDefinition;
  const providers = (readable?: ReadonlySet<string>) =>
    lookupOf(Object.values(sampleCatalog({ readable })));

  it("passes for readable ids and without a reader", async () => {
    await assertTargetsReadable({
      definition: definition(["g_pay"]),
      providers: providers(),
      reader: fakeReader,
    });
    await assertTargetsReadable({
      definition: definition(["g_web"]),
      providers: providers(new Set()),
      reader: undefined,
    });
  });

  it("throws BAD_REQUEST with every issue and its path", async () => {
    let thrown: unknown;
    try {
      await assertTargetsReadable({
        definition: definition(["g_web", "g_gone"]),
        providers: providers(new Set(["g_pay"])),
        reader: fakeReader,
      });
    } catch (error) {
      thrown = error;
    }
    const error = thrown as { code?: string; data?: { issues?: Array<{ path: unknown[] }> } };
    expect(error.code).toBe("BAD_REQUEST");
    expect(error.data?.issues?.map((i) => i.path.join(".")).toSorted()).toEqual([
      "triggers.0.target.groups.0",
      "triggers.0.target.groups.1",
    ]);
  });

  it("on update, tolerates a stored id deleted since", async () => {
    await assertTargetsReadable({
      definition: definition(["g_pay", "g_gone"]),
      previous: definition(["g_pay", "g_gone"]),
      providers: providers(new Set(["g_pay"])),
      reader: fakeReader,
    });
  });
});

describe("isRecordedFiring", () => {
  const payload = { outcome: { id: "incident.incident_opened", params: { minSeverity: "minor" } } };
  const fired = (input: Partial<Parameters<typeof isRecordedFiring>[0]>) =>
    isRecordedFiring({
      payload,
      outcomeId: "incident.incident_opened",
      params: { minSeverity: "minor" },
      ...input,
    });

  it("is a record of this outcome with the settings of now", () => {
    expect(fired({})).toBe(true);
  });

  it("is not one of another outcome, other settings, or a payload without a record", () => {
    expect(fired({ outcomeId: "incident.incident_resolved" })).toBe(false);
    expect(fired({ params: { minSeverity: "critical" } })).toBe(false);
    expect(fired({ payload: {} })).toBe(false);
  });
});

// Every trigger is checked with an instance of ITS entity kind. An incident or
// a maintenance window has its own id, never the id of the picked system.
describe("buildOutcomeChecks with a picked system", () => {
  const at = (day: number) => new Date(Date.UTC(2026, 0, day));
  const severe = {
    id: "severe_incident",
    domain: "incident",
    noun: "incident",
    entityKind: entityKind("incident"),
    targetDimensions: ["systems", "groups"] as const,
    anchor: () => ({ systemIds: ["s1"] }),
    latestInstanceFor: async ({ systemId }: { systemId: string }) =>
      systemId === "s1" ? "inc-1" : undefined,
  };
  const others: NonNullable<
    NonNullable<Parameters<typeof makeOutcomeHarness>[0]>["others"]
  > = [
    {
      pluginId: "incident",
      outcome: {
        ...incidentOpened,
        noun: "incident",
        latestInstanceFor: severe.latestInstanceFor,
      },
      states: { "inc-1": { status: "resolved" } },
    },
    {
      pluginId: "incident",
      outcome: {
        ...severe,
        id: "incident_resolved",
        shape: "state" as const,
        label: "Incident resolved",
        holds: ({ state }: { state: Record<string, unknown> }) => state.status === "resolved",
      },
      states: {},
    },
  ];
  const run = async ({
    event,
    systemId,
    environmentId,
  }: {
    event: string;
    systemId: string;
    environmentId?: string;
  }) => {
    const h = makeOutcomeHarness({ others });
    h.setState("s1", "unhealthy");
    const automation = outcomeAutomation({
      trigger: { event, target: { groups: ["g_pay"] } },
    });
    const { checks, memberPayload } = await buildOutcomeChecks({
      deps: h.deps,
      reads: {
        loadTransitions: async ({ kind }) =>
          kind === "incident"
            ? [{ field: "status", fromValue: "investigating", transitionedAt: at(2) }]
            : [{ field: "status", fromValue: "healthy", transitionedAt: at(2) }],
      },
      automation,
      triggers: automation.definition.triggers,
      payload: { sample: true },
      member: { systemId, environmentId },
    });
    return { check: [...checks.values()][0], memberPayload };
  };

  it.each([
    ["incident.incident_opened", "inc-1"],
    ["incident.incident_resolved", "inc-1"],
    [HEALTH_OUTCOME_ID, "s1"],
  ])("%s is checked with %s", async (event, instanceId) => {
    const { check, memberPayload } = await run({ event, systemId: "s1" });
    expect(check?.matched).toBe(true);
    expect(check?.outcome.member?.instanceId).toBe(instanceId);
    expect(memberPayload).toMatchObject({
      entity: { id: instanceId },
      anchor: { systemIds: ["s1"] },
    });
  });

  it("says plainly that there is nothing to check, without an id", async () => {
    const systemId = "4b0c9c0a-52cf-4a4e-9c1c-0a5e4b6f7a11";
    const { check, memberPayload } = await run({
      event: "incident.incident_opened",
      systemId,
      environmentId: "e1",
    });
    expect(memberPayload).toBeUndefined();
    expect(check?.matched).toBe(false);
    expect(check?.items[0]).toMatchObject({
      title: "There is nothing to check for this system yet",
      suggestion: undefined,
    });
    expect(String(check?.items[0]?.detail)).toStartWith(
      "It has no incident in that environment that this trigger could look at.",
    );
    expect(JSON.stringify(check)).not.toContain(systemId);
  });
});
