import { describe, expect, it } from "bun:test";
import type { AutomationDefinition } from "@checkstack/automation-common";
import { createOutcomeRegistry } from "./outcome-registry";
import { assertTargetsReadable, listOutcomeInfos } from "./router-outcomes";
import { healthOutcome, HEALTH_OUTCOME_ID } from "../dispatch/outcome-test-fixtures";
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
