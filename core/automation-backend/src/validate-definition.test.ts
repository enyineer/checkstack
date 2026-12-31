/**
 * Tests for the deep automation-definition validator.
 *
 * Builds a tiny trigger + action registry, then asserts that
 * `collectDefinitionIssues` surfaces structural errors, unknown
 * trigger/action ids, and — the gap this module closes — invalid
 * provider-action config values + unknown config keys.
 */
import { defineArtifactType } from "@checkstack/automation-backend-api";
import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  definePluginMetadata,
  testPluginMetadata,
  Versioned,
} from "@checkstack/common";
import type { AutomationDefinition } from "@checkstack/automation-common";
import { createActionRegistry } from "./action-registry";
import { createTriggerRegistry } from "./trigger-registry";
import { createArtifactTypeRegistry } from "./artifact-type-registry";
import {
  collectConnectionIdIssues,
  collectDefinitionIssues,
  type IntegrationConnectionLookup,
} from "./validate-definition";
import { defineAction, defineTrigger } from "@checkstack/automation-backend-api";
import { defineHook } from "@checkstack/common";

const meta = definePluginMetadata(testPluginMetadata({ pluginId: "test" }));

function makeDeps() {
  const triggerRegistry = createTriggerRegistry();
  const actionRegistry = createActionRegistry();

  triggerRegistry.register(
    defineTrigger({ category: "Test",
      id: "fired",
      label: "Fired",
      payloadSchema: z.object({ id: z.string() }),
      config: new Versioned({
        version: 1,
        schema: z.object({
          intervalSeconds: z
            .number()
            .int()
            .min(1)
            .max(1000)
            .describe("Interval in seconds"),
        }),
      }),
      // A trigger must be reachable via a hook or setup; this validator
      // only cares about the config schema, so a no-op setup suffices.
      setup: async () => async () => {},
    }),
    meta,
  );

  actionRegistry.register(
    defineAction({ category: "Test",
      id: "log",
      label: "Log",
      config: new Versioned({
        version: 1,
        schema: z.object({
          message: z.string().min(1).max(1000).describe("Message"),
          level: z
            .enum(["debug", "info", "warn", "error"])
            .default("info")
            .describe("Level"),
        }),
      }),
      execute: async () => ({ ok: true }),
    }),
    meta,
  );

  return { triggerRegistry, actionRegistry };
}

/**
 * Deps whose action registry includes a producing action (`test.create`,
 * `produces: "thing"`) so the artifact-id invariants can be exercised.
 */
const thingType = defineArtifactType({ id: "thing", label: "Thing", schema: z.unknown() });
const issueType = defineArtifactType({ id: "issue", label: "Issue", schema: z.unknown() });

function makeProducerDeps() {
  const { triggerRegistry, actionRegistry } = makeDeps();
  actionRegistry.register(
    defineAction({ category: "Test",
      id: "create",
      label: "Create Thing",
      config: new Versioned({ version: 1, schema: z.object({}) }),
      produces: thingType,
      execute: async () => ({ ok: true, artifact: { ok: true } }),
    }),
    meta,
  );
  return { triggerRegistry, actionRegistry };
}

/**
 * Deps with a connection-backed action (`test.create_issue`, bound to provider
 * `integration-jira.jira`) so the connectionId check can be exercised.
 */
function makeConnectionDeps() {
  const { triggerRegistry, actionRegistry } = makeProducerDeps();
  actionRegistry.register(
    defineAction({ category: "Test",
      id: "create_issue",
      label: "Create Jira issue",
      config: new Versioned({
        version: 1,
        schema: z.object({
          connectionId: z.string().min(1).max(200).describe("Connection"),
        }),
      }),
      connectionProviderId: "integration-jira.jira",
      produces: issueType,
      execute: async () => ({ ok: true, artifact: { key: "X-1" } }),
    }),
    meta,
  );
  return { triggerRegistry, actionRegistry };
}

/** A connection lookup that returns a fixed set of connection ids. */
function fakeConnectionLookup(
  idsByProvider: Record<string, string[] | undefined>,
): IntegrationConnectionLookup {
  return {
    listConnectionIds: async ({ providerId }) => idsByProvider[providerId],
  };
}

function baseDefinition(
  overrides: Partial<AutomationDefinition> = {},
): AutomationDefinition {
  return {
    name: "A",
    triggers: [{ event: "test.fired", config: { intervalSeconds: 5 } }],
    conditions: [],
    actions: [
      {
        action: "test.log",
        config: { message: "hi", level: "info" },
        enabled: true,
        continue_on_error: false,
      },
    ],
    mode: "single",
    concurrency_scope: "automation",
    max_runs: 1,
    ...overrides,
  };
}

describe("collectDefinitionIssues", () => {
  it("returns no issues for a fully valid definition", async () => {
    const issues = await collectDefinitionIssues(baseDefinition(), makeDeps());
    expect(issues).toEqual([]);
  });

  it("reports a time zone nobody knows, wherever the condition is", async () => {
    const time = (timezone?: string) => ({
      time: { after: "08:00", weekday: [1], ...(timezone ? { timezone } : {}) },
    });
    const definition = {
      ...baseDefinition(),
      conditions: [time("Europe/Berlin"), time(), { and: [{ not: time("Berlin") }] }],
      actions: [
        { choose: [{ when: time("Mars/Base"), sequence: [{ delay: { seconds: 1 } }] }], else: [{ condition: time("CEST+1x") }] },
      ],
    };
    const issues = await collectDefinitionIssues(definition, makeDeps());
    const zones = issues.filter(({ path }) => path.at(-1) === "timezone");
    expect(zones.map(({ path }) => path.join("."))).toEqual([
      "conditions.2.and.0.not.time.timezone",
      "actions.0.choose.0.when.time.timezone",
      "actions.0.else.0.condition.time.timezone",
    ]);
    expect(zones[0]?.message).toContain("Europe/Berlin");
  });

  it("applies the size limits to what is saved, not to what is stored", async () => {
    const definition = { ...baseDefinition(), description: "x".repeat(200_000) };
    expect(await collectDefinitionIssues(definition, makeDeps())).toHaveLength(1);
    expect(
      await collectDefinitionIssues(definition, { ...makeDeps(), stored: true }),
    ).toEqual([]);
  });

  it("rejects the removed trigger.eventId alias with its path and the fix", async () => {
    const def = baseDefinition({
      conditions: ['trigger.eventId == "test.fired"'],
      actions: [
        {
          action: "test.log",
          config: { message: "{{ trigger['eventId'] }}", level: "info" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    const aliasIssues = issues.filter((i) => i.message.includes("trigger.eventId"));
    expect(aliasIssues.map((i) => i.path.join("."))).toEqual([
      "conditions.0",
      "actions.0.config.message",
    ]);
    expect(aliasIssues[0]?.message).toContain('Use "trigger.event"');
  });

  it("accepts trigger.event and look-alike keys", async () => {
    const def = baseDefinition({
      conditions: ['trigger.event == "test.fired" && mytrigger.eventId != trigger.eventIds'],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    // Neither is the removed alias; both are names that do not exist.
    expect(issues.map((issue) => issue.message)).toEqual([
      expect.stringContaining('"mytrigger" does not exist'),
      expect.stringContaining('"trigger.eventIds" does not exist'),
    ]);
  });

  it("flags an invalid enum value in a provider action config", async () => {
    const def = baseDefinition({
      actions: [
        {
          action: "test.log",
          config: { message: "hi", level: "debugthisiswrong" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    expect(issues.length).toBeGreaterThan(0);
    const levelIssue = issues.find((i) => i.path.join(".") === "actions.0.config.level");
    expect(levelIssue).toBeDefined();
  });

  it("flags a missing required config field", async () => {
    const def = baseDefinition({
      actions: [
        {
          action: "test.log",
          config: { level: "info" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    expect(
      issues.some((i) => i.path.join(".") === "actions.0.config.message"),
    ).toBe(true);
  });

  it("flags an unknown config key (strict)", async () => {
    const def = baseDefinition({
      actions: [
        {
          action: "test.log",
          config: { message: "hi", level: "info", levle: "typo" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    expect(issues.length).toBeGreaterThan(0);
    // The unknown key is reported under the action's config path.
    expect(issues.some((i) => i.path[0] === "actions" && i.path.includes("config"))).toBe(true);
  });

  it("flags an unknown action id", async () => {
    const def = baseDefinition({
      actions: [
        {
          action: "test.does_not_exist",
          config: {},
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    const issue = issues.find((i) => i.path.join(".") === "actions.0.action");
    expect(issue?.message).toMatch(/Unknown action/);
  });

  it("flags an unknown trigger event", async () => {
    const def = baseDefinition({
      triggers: [{ event: "nope.gone" }],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    const issue = issues.find((i) => i.path.join(".") === "triggers.0.event");
    expect(issue?.message).toMatch(/Unknown trigger/);
  });

  it("flags an invalid trigger config value", async () => {
    const def = baseDefinition({
      triggers: [{ event: "test.fired", config: { intervalSeconds: 0 } }],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    expect(
      issues.some(
        (i) => i.path.join(".") === "triggers.0.config.intervalSeconds",
      ),
    ).toBe(true);
  });

  it("validates configs nested inside a choose branch", async () => {
    const def = baseDefinition({
      actions: [
        {
          choose: [
            {
              when: "true",
              sequence: [
                {
                  action: "test.log",
                  config: { message: "hi", level: "bogus" },
                  enabled: true,
                  continue_on_error: false,
                },
              ],
            },
          ],
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    expect(
      issues.some(
        (i) =>
          i.path.join(".") === "actions.0.choose.0.sequence.0.config.level",
      ),
    ).toBe(true);
  });

  it("returns structural issues for a malformed top-level shape", async () => {
    const issues = await collectDefinitionIssues(
      { name: "", triggers: [] },
      makeDeps(),
    );
    expect(issues.length).toBeGreaterThan(0);
  });

  it("rejects a duplicate action id", async () => {
    const def = baseDefinition({
      actions: [
        {
          id: "dup",
          action: "test.log",
          config: { message: "a", level: "info" },
          enabled: true,
          continue_on_error: false,
        },
        {
          id: "dup",
          action: "test.log",
          config: { message: "b", level: "info" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    const dupIssue = issues.find(
      (i) => i.path.join(".") === "actions.1.id",
    );
    expect(dupIssue?.message).toMatch(/must be unique/);
  });

  it("rejects a producing action that has no id", async () => {
    const deps = makeProducerDeps();
    const def = baseDefinition({
      actions: [
        {
          action: "test.create",
          config: {},
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, deps);
    const idIssue = issues.find((i) => i.path.join(".") === "actions.0.id");
    expect(idIssue?.message).toMatch(/needs a name/);
  });

  it("accepts a producing action that has an id", async () => {
    const deps = makeProducerDeps();
    const def = baseDefinition({
      actions: [
        {
          id: "make_thing",
          action: "test.create",
          config: {},
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, deps);
    expect(issues).toEqual([]);
  });

  it("rejects a hyphenated action id via the structural pass", async () => {
    const def = baseDefinition({
      actions: [
        {
          id: "bad-id",
          action: "test.log",
          config: { message: "hi", level: "info" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    expect(
      issues.some((i) => i.path.includes("id")),
    ).toBe(true);
  });

  // ─── Artifact / template wiring ────────────────────────────────────────

  it("flags an artifacts.<id> reference to a non-existent producer", async () => {
    const def = baseDefinition({
      actions: [
        {
          action: "test.log",
          config: { message: "Issue {{ artifacts.ghost.key }}", level: "info" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    const wiring = issues.find((i) => i.message.includes('step "ghost"'));
    expect(wiring).toBeDefined();
    expect(wiring?.path.join(".")).toBe("actions.0.config.message");
  });

  it("accepts an artifacts.<id> reference wired to a real earlier producer", async () => {
    const deps = makeProducerDeps();
    const def = baseDefinition({
      actions: [
        {
          id: "make_thing",
          action: "test.create",
          config: {},
          enabled: true,
          continue_on_error: false,
        },
        {
          action: "test.log",
          config: {
            message: "made {{ artifacts.make_thing.thing.ok }}",
            level: "info",
          },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, deps);
    expect(issues).toEqual([]);
  });

  it("does not flag built-in template roots (trigger/variables/now)", async () => {
    const def = baseDefinition({
      actions: [
        { variables: { x: 1 } },
        {
          action: "test.log",
          config: {
            message: "{{ trigger.payload.id }} at {{ now }} {{ variables.x }}",
            level: "info",
          },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    expect(issues).toEqual([]);
  });

  it("flags an unwired artifacts ref inside a choose `when` condition", async () => {
    const def = baseDefinition({
      actions: [
        {
          choose: [
            {
              when: "artifacts.ghost.key == 'x'",
              sequence: [
                {
                  action: "test.log",
                  config: { message: "hi", level: "info" },
                  enabled: true,
                  continue_on_error: false,
                },
              ],
            },
          ],
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    expect(
      issues.some(
        (i) =>
          i.path.join(".") === "actions.0.choose.0.when" &&
          i.message.includes('step "ghost"'),
      ),
    ).toBe(true);
  });

  it("does not flag the literal word artifacts outside a template span", async () => {
    const def = baseDefinition({
      actions: [
        {
          action: "test.log",
          config: { message: "we publish artifacts.nightly nightly", level: "info" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, makeDeps());
    expect(issues).toEqual([]);
  });

  it("flags a wrong artifact-type segment for a real producer", async () => {
    const deps = makeProducerDeps();
    const def = baseDefinition({
      actions: [
        {
          id: "make_thing",
          action: "test.create",
          config: {},
          enabled: true,
          continue_on_error: false,
        },
        {
          choose: [
            {
              // `test.create` produces "thing"; the model dropped that segment
              // and gated on `.ok` directly, which resolves to undefined at run
              // time and makes the gate misfire.
              when: "not artifacts.make_thing.ok",
              sequence: [
                {
                  action: "test.log",
                  config: { message: "hi", level: "info" },
                  enabled: true,
                  continue_on_error: false,
                },
              ],
            },
          ],
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, deps);
    const wiring = issues.find((i) =>
      i.message.includes("make_thing.ok"),
    );
    expect(wiring).toBeDefined();
    expect(wiring?.message).toContain('is "thing"');
    expect(wiring?.message).toContain("make_thing.thing.<field>");
    expect(wiring?.path.join(".")).toBe("actions.1.choose.0.when");
  });

  it("accepts a bare artifacts.<id> whole-object reference", async () => {
    const deps = makeProducerDeps();
    const def = baseDefinition({
      actions: [
        {
          id: "make_thing",
          action: "test.create",
          config: {},
          enabled: true,
          continue_on_error: false,
        },
        {
          action: "test.log",
          config: { message: "{{ artifacts.make_thing }}", level: "info" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, deps);
    expect(issues).toEqual([]);
  });

  it("accepts a correct artifact-type segment in bracket form", async () => {
    const deps = makeProducerDeps();
    const def = baseDefinition({
      actions: [
        {
          id: "make_thing",
          action: "test.create",
          config: {},
          enabled: true,
          continue_on_error: false,
        },
        {
          action: "test.log",
          config: {
            message: 'made {{ artifacts["make_thing"]["thing"].ok }}',
            level: "info",
          },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, deps);
    expect(issues).toEqual([]);
  });

  // ─── connectionId references ───────────────────────────────────────────

  it("flags an unknown connectionId on a provider action", async () => {
    const deps = makeConnectionDeps();
    const def = baseDefinition({
      actions: [
        {
          id: "open_issue",
          action: "test.create_issue",
          config: { connectionId: "made-up" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, {
      ...deps,
      connectionLookup: fakeConnectionLookup({
        "integration-jira.jira": ["conn-real"],
      }),
    });
    const issue = issues.find(
      (i) => i.path.join(".") === "actions.0.config.connectionId",
    );
    expect(issue?.message).toMatch(/references a connection that does not exist/);
  });

  it("accepts a known connectionId on a provider action", async () => {
    const deps = makeConnectionDeps();
    const def = baseDefinition({
      actions: [
        {
          id: "open_issue",
          action: "test.create_issue",
          config: { connectionId: "conn-real" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, {
      ...deps,
      connectionLookup: fakeConnectionLookup({
        "integration-jira.jira": ["conn-real"],
      }),
    });
    expect(issues).toEqual([]);
  });

  it("does not check a templated connectionId (resolved at run time)", async () => {
    const deps = makeConnectionDeps();
    const def = baseDefinition({
      actions: [
        { variables: { connId: "c1" } },
        {
          id: "open_issue",
          action: "test.create_issue",
          config: { connectionId: "{{ variables.connId }}" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, {
      ...deps,
      connectionLookup: fakeConnectionLookup({ "integration-jira.jira": [] }),
    });
    expect(issues).toEqual([]);
  });

  it("emits a soft note when the connection lookup fails", async () => {
    const deps = makeConnectionDeps();
    const def = baseDefinition({
      actions: [
        {
          id: "open_issue",
          action: "test.create_issue",
          config: { connectionId: "conn-real" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, {
      ...deps,
      connectionLookup: fakeConnectionLookup({
        "integration-jira.jira": undefined,
      }),
    });
    expect(
      issues.some((i) => i.message.includes("Could not verify the connectionId")),
    ).toBe(true);
  });

  it("skips the connectionId check when no lookup is injected", async () => {
    const deps = makeConnectionDeps();
    const def = baseDefinition({
      actions: [
        {
          id: "open_issue",
          action: "test.create_issue",
          config: { connectionId: "made-up" },
          enabled: true,
          continue_on_error: false,
        },
      ],
    });
    const issues = await collectDefinitionIssues(def, deps);
    expect(
      issues.some((i) => i.path.includes("connectionId")),
    ).toBe(false);
  });
});

describe("collectConnectionIdIssues", () => {
  it("walks a single provider action via an abstract resolver", async () => {
    const issues = await collectConnectionIdIssues({
      actions: [
        {
          id: "open_issue",
          action: "integration-jira.create_issue",
          config: { connectionId: "nope" },
          enabled: true,
          continue_on_error: false,
        },
      ],
      resolveConnectionProviderId: (id) =>
        id === "integration-jira.create_issue"
          ? "integration-jira.jira"
          : undefined,
      connectionLookup: fakeConnectionLookup({
        "integration-jira.jira": ["conn-a"],
      }),
    });
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toMatch(/references a connection that does not exist/);
  });

  it("returns no issues for a non-connection action", async () => {
    const issues = await collectConnectionIdIssues({
      actions: [
        {
          action: "test.log",
          config: { connectionId: "irrelevant" },
          enabled: true,
          continue_on_error: false,
        },
      ],
      resolveConnectionProviderId: () => undefined,
      connectionLookup: fakeConnectionLookup({}),
    });
    expect(issues).toEqual([]);
  });
});

describe("find_artifact / close_artifact validation", () => {
  function deps() {
    const artifactTypes = createArtifactTypeRegistry();
    artifactTypes.register(
      defineArtifactType({ id: "issue", label: "Issue", schema: z.object({ key: z.string() }) }),
      meta,
    );
    return { ...makeDeps(), artifactTypes };
  }
  const issuesOf = (actions: unknown[]) =>
    collectDefinitionIssues({ ...baseDefinition(), actions }, deps());

  it("accepts a find by subject feeding a close and a later reference", async () => {
    expect(
      await issuesOf([
        { id: "open_issue", find_artifact: { type: "test.issue", key: "subject" } },
        {
          action: "test.log",
          config: { message: "{{ artifacts.open_issue.issue.key }}" },
        },
        { close_artifact: { artifact: "{{ artifacts.open_issue.issue }}" } },
      ]),
    ).toEqual([]);
  });

  it("rejects an unknown type, an invalid from and a blank key, all at once", async () => {
    const issues = await issuesOf([
      {
        id: "f",
        find_artifact: { type: "test.nope", from: "not an id!", key: "  " },
      },
    ]);
    expect(issues.map((issue) => issue.path.join("."))).toEqual([
      "actions.0.find_artifact.type",
      "actions.0.find_artifact.from",
      "actions.0.find_artifact.key",
    ]);
  });

  it("requires an id on find_artifact", async () => {
    const issues = await issuesOf([{ find_artifact: { type: "test.issue" } }]);
    expect(issues.map((issue) => issue.path.join("."))).toContain("actions.0.id");
  });

  it("accepts any_automation and an automation id as from", async () => {
    expect(
      await issuesOf([
        { id: "a", find_artifact: { type: "test.issue", from: "any_automation" } },
        { id: "b", find_artifact: { type: "test.issue", from: "0d6c1f9e-auto" } },
      ]),
    ).toEqual([]);
  });

  it("rejects a close_artifact that names no earlier producer or finder", async () => {
    const issues = await issuesOf([
      { close_artifact: { artifact: "{{ artifacts.missing.issue }}" } },
      { close_artifact: { artifact: "OPS-1" } },
    ]);
    expect(issues.map((issue) => issue.path.join(".")).toSorted()).toEqual([
      "actions.0.close_artifact.artifact",
      "actions.1.close_artifact.artifact",
    ]);
  });
});

describe("trigger ids that are used twice", () => {
  const deps = () => {
    const made = makeDeps();
    made.triggerRegistry.register(
      defineTrigger({
        category: "Test",
        id: "tick",
        label: "Tick",
        payloadSchema: z.object({}),
        setup: async () => async () => {},
      }),
      meta,
    );
    made.triggerRegistry.register(
      defineTrigger({
        category: "Test",
        id: "made",
        label: "Made",
        payloadSchema: z.object({}),
        hook: defineHook({ plugin: meta, id: "made", payload: z.object({}) }),
      }),
      meta,
    );
    return made;
  };
  const issuesFor = async (triggers: unknown[]) => {
    const issues = await collectDefinitionIssues(
      { ...baseDefinition(), triggers, actions: [] },
      deps(),
    );
    return issues.filter((issue) => issue.message.includes("already has the id"));
  };

  it.each([
    ["two schedules", [{ event: "test.tick" }, { event: "test.tick" }]],
    [
      "a waiting period",
      [{ event: "test.made" }, { event: "test.made", for: { seconds: 60 } }],
    ],
    [
      "a window on an assigned id",
      [
        { id: "a", event: "test.tick" },
        { id: "a", event: "test.fired", window: { count: 2, minutes: 5 } },
      ],
    ],
  ])("refuses %s", async (_, triggers) => {
    const [issue] = await issuesFor(triggers);
    expect(issue?.path).toEqual(["triggers", 1, "id"]);
  });

  it.each([
    [
      "plain event triggers with their own filters",
      [{ event: "test.made", filter: "true" }, { event: "test.made", filter: "false" }],
    ],
    ["schedules with their own ids", [{ id: "a", event: "test.tick" }, { id: "b", event: "test.tick" }]],
  ])("accepts %s", async (_, triggers) => {
    expect(await issuesFor(triggers)).toEqual([]);
  });
});
