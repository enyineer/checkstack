import { describe, expect, it } from "bun:test";
import type {
  ActionInfo,
  OutcomeInfo,
  TriggerInfo,
} from "@checkstack/automation-common";
import { ACTION_KIND_META, type ActionKind } from "./action-helpers";
import {
  ADD_TABS,
  BUILDING_BLOCK_GROUPS,
  defaultTabFor,
  displayOrder,
  groupAddItems,
  isBuildingBlockKind,
  moveHighlight,
  outcomeTargetFilter,
  schemaFields,
  settleHighlight,
  tabsForAddPoint,
  visibleAddItems,
  type AddPoint,
} from "./add-dialog.logic";

const triggers: TriggerInfo[] = [
  {
    qualifiedId: "incident.created",
    displayName: "Incident created",
    description: "An incident was opened",
    category: "Incidents",
    ownerPluginId: "incident",
    payloadSchema: {},
  },
  {
    qualifiedId: "automation.cron",
    displayName: "Schedule",
    category: "Time",
    ownerPluginId: "automation",
    payloadSchema: {},
    configSchema: {
      type: "object",
      properties: {
        cronPattern: { title: "Cron pattern", description: "When to run" },
        hidden: { "x-hidden": true },
      },
      required: ["cronPattern"],
    },
  },
] as TriggerInfo[];

const actions: ActionInfo[] = [
  {
    qualifiedId: "notification.notify",
    displayName: "Notify user",
    description: "Send a notification",
    category: "Notifications",
    ownerPluginId: "notification",
    configSchema: {},
  },
  {
    qualifiedId: "jira.create-issue",
    displayName: "Create issue",
    category: "Jira",
    ownerPluginId: "integration-jira",
    configSchema: {},
    produces: "jira.issue",
  },
] as ActionInfo[];

const context = { triggers, actions };

describe("tabs per add point", () => {
  const ids = (addPoint: AddPoint) => tabsForAddPoint({ addPoint }).map((tab) => tab.id);

  it("offers only what fits where you add", () => {
    expect(ids("triggers")).toEqual(["outcomes", "triggers"]);
    expect(ids("conditions")).toEqual(["outcomes", "conditions"]);
    expect(ids("actions")).toEqual(["outcomes", "conditions", "actions", "building-blocks"]);
  });

  it("drops the Outcomes tab when the instance has no outcomes", () => {
    const withContext = (addPoint: AddPoint) =>
      tabsForAddPoint({ addPoint, context }).map((tab) => tab.id);
    expect(withContext("triggers")).toEqual(["triggers"]);
    expect(withContext("actions")).toEqual(["conditions", "actions", "building-blocks"]);
    expect(defaultTabFor({ addPoint: "triggers", context })).toBe("triggers");
    expect(defaultTabFor({ addPoint: "conditions", context })).toBe("conditions");
  });

  it("names the generic trigger tab Advanced: events", () => {
    expect(ADD_TABS.find((tab) => tab.id === "triggers")?.label).toBe("Advanced: events");
  });

  it("preselects the add point's own tab, which it always offers", () => {
    for (const addPoint of ["triggers", "conditions", "actions"] as const) {
      const tab = defaultTabFor({ addPoint });
      expect(ids(addPoint)).toContain(tab);
    }
    expect(defaultTabFor({ addPoint: "actions" })).toBe("actions");
  });

  it("uses sentence-case tab labels", () => {
    for (const tab of ADD_TABS) {
      expect(tab.label[0]).toBe(tab.label[0]!.toUpperCase());
      expect(tab.label.slice(1)).toBe(tab.label.slice(1).toLowerCase());
    }
  });
});

const outcomeTriggers: TriggerInfo[] = [
  ...triggers,
  {
    qualifiedId: "healthcheck.system_unhealthy",
    displayName: "System becomes unhealthy",
    description: "System becomes unhealthy",
    category: "health",
    ownerPluginId: "healthcheck",
    payloadSchema: {},
    configSchema: { type: "object", properties: { status: { title: "Status" } } },
    outcome: {
      domain: "health",
      entityKind: "system_health",
      shape: "state",
      targetDimensions: ["systems", "groups", "environments", "teams"],
      conditionLabel: "System is unhealthy",
    },
  },
  {
    qualifiedId: "maintenance.system_in_maintenance",
    displayName: "System enters maintenance",
    category: "maintenance",
    ownerPluginId: "maintenance",
    payloadSchema: {},
    outcome: {
      domain: "maintenance",
      entityKind: "system_maintenance",
      shape: "state",
      targetDimensions: ["systems", "groups"],
      conditionLabel: "System is in maintenance",
    },
  },
  {
    qualifiedId: "incident.opened_for_system",
    displayName: "Incident opened",
    category: "incidents",
    ownerPluginId: "incident",
    payloadSchema: {},
    outcome: {
      domain: "incidents",
      entityKind: "incident",
      shape: "event",
      targetDimensions: ["systems"],
    },
  },
] as TriggerInfo[];

describe("outcomes tab", () => {
  const outcomeContext = (addPoint: AddPoint) => ({
    triggers: outcomeTriggers,
    actions,
    addPoint,
  });

  it("is the default where triggers and conditions are added", () => {
    expect(defaultTabFor({ addPoint: "triggers", context: outcomeContext("triggers") })).toBe(
      "outcomes",
    );
    expect(
      defaultTabFor({ addPoint: "conditions", context: outcomeContext("conditions") }),
    ).toBe("outcomes");
    expect(defaultTabFor({ addPoint: "actions", context: outcomeContext("actions") })).toBe(
      "actions",
    );
  });

  it("lists outcome triggers grouped by domain with their trigger labels", () => {
    const items = displayOrder(
      visibleAddItems({ tab: "outcomes", context: outcomeContext("triggers"), query: "" }),
    );
    expect(groupAddItems(items).map((group) => group.category)).toEqual([
      "Health",
      "Incidents",
      "Maintenance",
    ]);
    expect(items.map((item) => item.label)).toEqual([
      "System becomes unhealthy",
      "Incident opened",
      "System enters maintenance",
    ]);
    expect(items[0]!.payload).toEqual({
      type: "outcome-trigger",
      event: "healthcheck.system_unhealthy",
    });
    // A description that only repeats the label is dropped.
    expect(items[0]!.description).toBeUndefined();
    expect(items[0]!.fields.map((field) => field.name)).toEqual(["Status"]);
  });

  it("lists condition labels (state outcomes only) in the conditions context", () => {
    const items = visibleAddItems({
      tab: "outcomes",
      context: outcomeContext("conditions"),
      query: "",
    });
    expect(items.map((item) => item.label)).toEqual([
      "System is unhealthy",
      "System is in maintenance",
    ]);
    expect(items[1]!.payload).toEqual({
      type: "outcome-condition",
      outcomeId: "maintenance.system_in_maintenance",
    });
  });

  it("keeps outcomes out of Advanced: events", () => {
    const events = visibleAddItems({
      tab: "triggers",
      context: outcomeContext("triggers"),
      query: "",
    });
    expect(events.map((item) => item.id).toSorted()).toEqual([
      "automation.cron",
      "incident.created",
    ]);
  });

  it("filters to outcomes whose dimensions cover the picked target", () => {
    const ids = (target: Parameters<typeof outcomeTargetFilter>[0]) =>
      visibleAddItems({
        tab: "outcomes",
        context: outcomeContext("triggers"),
        query: "",
        filters: [outcomeTargetFilter(target)],
      }).map((item) => item.id);
    expect(ids(undefined)).toHaveLength(3);
    expect(ids({ groups: ["g1"] }).toSorted()).toEqual([
      "healthcheck.system_unhealthy",
      "maintenance.system_in_maintenance",
    ]);
    expect(ids({ systems: ["s1"], exclude: { teams: ["t1"] } })).toEqual([
      "healthcheck.system_unhealthy",
    ]);
    // Other tabs are not narrowed by the target.
    expect(
      visibleAddItems({
        tab: "actions",
        context: outcomeContext("actions"),
        query: "",
        filters: [outcomeTargetFilter({ teams: ["t1"] })],
      }),
    ).toHaveLength(2);
  });

  it("finds an outcome by its condition label and domain", () => {
    const search = (query: string) =>
      visibleAddItems({ tab: "outcomes", context: outcomeContext("triggers"), query }).map(
        (item) => item.id,
      );
    expect(search("in maintenance")).toEqual(["maintenance.system_in_maintenance"]);
    expect(search("health")).toEqual(["healthcheck.system_unhealthy"]);
  });

  it("takes condition entries from the outcome catalogue, condition-only ones included", () => {
    const catalogue: OutcomeInfo[] = [
      {
        qualifiedId: "incident.incident_open",
        label: "Incident open",
        conditionLabel: "System has an open incident",
        domain: "incidents",
        entityKind: "incident",
        shape: "state",
        ownerPluginId: "incident",
        targetDimensions: ["systems", "groups", "teams"],
        conditionOnly: true,
        condition: true,
        behaviors: [],
        supportsAggregate: true,
        supportsHeldSince: true,
        paramsSchema: { type: "object", properties: { minSeverity: { title: "Minimum severity" } } },
      },
      {
        qualifiedId: "incident.incident_opened",
        label: "Incident opened",
        domain: "incidents",
        entityKind: "incident",
        shape: "event",
        ownerPluginId: "incident",
        targetDimensions: ["systems"],
        conditionOnly: false,
        condition: false,
        behaviors: ["each"],
        supportsAggregate: false,
        supportsHeldSince: false,
      },
    ];
    const items = visibleAddItems({
      tab: "outcomes",
      context: { triggers: outcomeTriggers, actions, outcomes: catalogue, addPoint: "conditions" },
      query: "",
    });
    expect(items.map((item) => item.label)).toEqual(["System has an open incident"]);
    expect(items[0]!.payload).toEqual({
      type: "outcome-condition",
      outcomeId: "incident.incident_open",
    });
    expect(items[0]!.fields.map((field) => field.name)).toEqual(["Minimum severity"]);
    expect(items[0]!.facts).toContainEqual({ label: "Kind", value: "condition only" });
  });

  it("hides condition-only outcomes from the trigger list", () => {
    const conditionOnly = {
      ...outcomeTriggers[3]!,
      qualifiedId: "x.only_condition",
      outcome: { ...outcomeTriggers[3]!.outcome!, conditionOnly: true },
    } as TriggerInfo;
    const items = visibleAddItems({
      tab: "outcomes",
      context: { triggers: [conditionOnly], actions, addPoint: "triggers" },
      query: "",
    });
    expect(items).toEqual([]);
  });
});

/** Plain triggers the problems plugin lists with the outcomes. */
const problemTriggers: TriggerInfo[] = [
  {
    qualifiedId: "automation.problem_opened",
    displayName: "Problem opened",
    description: "Fires when a new problem opens.",
    category: "Problems",
    ownerPluginId: "automation",
    payloadSchema: {},
    contextKeyLabel: "problem",
    pickerGroup: "outcomes",
  },
  {
    qualifiedId: "automation.problem_closed",
    displayName: "Problem closed",
    category: "Problems",
    ownerPluginId: "automation",
    payloadSchema: {},
    pickerGroup: "outcomes",
  },
] as TriggerInfo[];

describe("triggers listed with the outcomes (problem triggers)", () => {
  const withProblems = (addPoint: AddPoint) => ({
    triggers: [...outcomeTriggers, ...problemTriggers],
    actions,
    addPoint,
  });

  it("lists them in Outcomes under their category, as plain triggers", () => {
    const items = displayOrder(
      visibleAddItems({ tab: "outcomes", context: withProblems("triggers"), query: "" }),
    );
    expect(groupAddItems(items).map((group) => group.category)).toEqual([
      "Health",
      "Incidents",
      "Maintenance",
      "Problems",
    ]);
    const problems = items.filter((item) => item.category === "Problems");
    expect(problems.map((item) => item.label)).toEqual(["Problem closed", "Problem opened"]);
    expect(problems.map((item) => item.payload)).toEqual([
      { type: "trigger", event: "automation.problem_closed" },
      { type: "trigger", event: "automation.problem_opened" },
    ]);
    expect(problems[1]!.facts).toContainEqual({ label: "Runs per", value: "problem" });
  });

  it("keeps them out of Advanced: events", () => {
    const events = visibleAddItems({ tab: "triggers", context: withProblems("triggers"), query: "" });
    expect(events.map((item) => item.id).toSorted()).toEqual([
      "automation.cron",
      "incident.created",
    ]);
  });

  it("does not offer them as conditions", () => {
    const items = visibleAddItems({ tab: "outcomes", context: withProblems("conditions"), query: "" });
    expect(items.map((item) => item.id)).not.toContain("automation.problem_opened");
  });

  it("hides them once a target is picked, since they take no target", () => {
    const ids = (target: Parameters<typeof outcomeTargetFilter>[0]) =>
      visibleAddItems({
        tab: "outcomes",
        context: withProblems("triggers"),
        query: "",
        filters: [outcomeTargetFilter(target)],
      }).map((item) => item.id);
    expect(ids(undefined)).toContain("automation.problem_opened");
    expect(ids({ systems: ["s1"] })).not.toContain("automation.problem_opened");
  });

  it("make the Outcomes tab the default even without registered outcomes", () => {
    const context = { triggers: [...triggers, ...problemTriggers], actions };
    expect(tabsForAddPoint({ addPoint: "triggers", context }).map((tab) => tab.id)).toEqual([
      "outcomes",
      "triggers",
    ]);
    expect(defaultTabFor({ addPoint: "triggers", context })).toBe("outcomes");
    // No condition comes from them, so conditions still fall back.
    expect(defaultTabFor({ addPoint: "conditions", context })).toBe("conditions");
  });

  it("ignores the hint on an outcome trigger, which is always an outcome", () => {
    const outcome = { ...outcomeTriggers[2]!, pickerGroup: "events" } as TriggerInfo;
    const items = visibleAddItems({
      tab: "outcomes",
      context: { triggers: [outcome], actions, addPoint: "triggers" },
      query: "",
    });
    expect(items.map((item) => item.payload.type)).toEqual(["outcome-trigger"]);
  });
});

describe("building blocks", () => {
  it("cover every action kind except provider actions, exactly once", () => {
    const listed = BUILDING_BLOCK_GROUPS.flatMap((group) => group.kinds);
    const expected = (Object.keys(ACTION_KIND_META) as ActionKind[]).filter(
      isBuildingBlockKind,
    );
    expect(listed.toSorted()).toEqual(expected.toSorted());
    expect(new Set(listed).size).toBe(listed.length);
    expect(listed).not.toContain("action");
  });

  it("keep flow kinds out of the Actions tab", () => {
    const actionItems = visibleAddItems({ tab: "actions", context, query: "" });
    expect(actionItems.every((item) => item.payload.type === "provider-action")).toBe(true);
    const blocks = visibleAddItems({ tab: "building-blocks", context, query: "" });
    expect(blocks.map((item) => item.id)).toContain("choose");
    expect(blocks.every((item) => item.payload.type === "action-kind")).toBe(true);
  });
});

describe("items", () => {
  it("builds trigger items with preview facts and schema fields", () => {
    const items = visibleAddItems({ tab: "triggers", context, query: "" });
    const cron = items.find((item) => item.id === "automation.cron")!;
    expect(cron.payload).toEqual({ type: "trigger", event: "automation.cron" });
    expect(cron.fields).toEqual([
      { name: "Cron pattern", description: "When to run", required: true },
    ]);
    expect(cron.facts).toContainEqual({ label: "Plugin", value: "automation" });
  });

  it("searches label, description, category and ids", () => {
    const search = (query: string) =>
      visibleAddItems({ tab: "actions", context, query }).map((item) => item.id);
    expect(search("notify")).toEqual(["notification.notify"]);
    expect(search("JIRA")).toEqual(["jira.create-issue"]);
    expect(search("integration-jira")).toEqual(["jira.create-issue"]);
    expect(search("nothing-like-this")).toEqual([]);
  });

  it("applies extra filters (the target-first seam)", () => {
    const items = visibleAddItems({
      tab: "actions",
      context,
      query: "",
      filters: [(item) => item.category === "Jira"],
    });
    expect(items.map((item) => item.id)).toEqual(["jira.create-issue"]);
  });

  it("condition items use sentence case and condition payloads", () => {
    const items = visibleAddItems({ tab: "conditions", context, query: "" });
    const numeric = items.find((item) => item.id === "numeric_state")!;
    expect(numeric.label).toBe("Numeric state");
    expect(numeric.payload).toEqual({ type: "condition", kind: "numeric_state" });
  });

  it("groups by category in display order", () => {
    const items = visibleAddItems({ tab: "building-blocks", context, query: "" });
    const groups = groupAddItems(items);
    expect(groups.map((group) => group.category)).toEqual([
      "Flow",
      "Timing",
      "Control",
      "Data",
    ]);
    expect(displayOrder(items).map((item) => item.id)).toEqual(
      groups.flatMap((group) => group.items.map((item) => item.id)),
    );
  });

  it("reads top-level settings from a schema and tolerates junk", () => {
    expect(schemaFields(undefined)).toEqual([]);
    expect(schemaFields({ properties: { a: {} } })).toEqual([
      { name: "a", description: undefined, required: false },
    ]);
  });
});

describe("keyboard highlight", () => {
  const ids = ["a", "b", "c"];

  it("moves and wraps", () => {
    expect(moveHighlight({ ids, current: "a", delta: 1 })).toBe("b");
    expect(moveHighlight({ ids, current: "c", delta: 1 })).toBe("a");
    expect(moveHighlight({ ids, current: "a", delta: -1 })).toBe("c");
  });

  it("starts at an end when nothing is highlighted", () => {
    expect(moveHighlight({ ids, current: undefined, delta: 1 })).toBe("a");
    expect(moveHighlight({ ids, current: "gone", delta: -1 })).toBe("c");
    expect(moveHighlight({ ids: [], current: undefined, delta: 1 })).toBeUndefined();
  });

  it("settles on a visible item after the list changes", () => {
    expect(settleHighlight({ ids, current: "b" })).toBe("b");
    expect(settleHighlight({ ids, current: "gone" })).toBe("a");
    expect(settleHighlight({ ids: [], current: "a" })).toBeUndefined();
  });
});
