/**
 * Guard: every YAML example of the docs is accepted by the schemas it is written
 * for. 22 of 39 automation examples were not: they used ids, enum values and
 * keys that do not exist, so a reader who pasted one got an error, or an
 * automation that saves and never does what the page says.
 *
 * - An automation, or a part of one, runs through the validation of the backend
 *   against the triggers, actions, outcomes and artifact types of EVERY plugin.
 * - A `checkstack.io` manifest runs through the GitOps validator with every
 *   health-check strategy and collector of the repository.
 * - Expressions read only what the template scope of the engine has, and only
 *   payload fields one of the triggers of the example declares.
 *
 * A fragment that cannot stand on its own is marked ` ```yaml partial `.
 */
import { describe, expect, it } from "bun:test";
import path from "node:path";
import { z } from "zod";
import { AutomationDefinitionSchema } from "../core/automation-common/src/schemas.ts";
import { validateTemplateContributions } from "../core/automation-backend/src/template-harness.ts";
import { AssertionSetInputSchema, testPluginMetadata } from "../core/common/src";
import { validateManifest } from "../core/gitops-backend/src/manifest/validate-manifest";
import { CHECKSTACK_API_VERSION } from "../core/gitops-common/src";
import type { CollectorRegistryStore, StrategyRegistry } from "../core/healthcheck-execution/src";
import { captureRegistrations } from "../core/scripts/src/doctor/capture-registrations.ts";
import { isRecord, sortCalls, type Captured } from "./automation-registrations.logic";
import { readCodeBlocks, readDocsPages } from "./docs-markdown.logic";
import { classifyYaml, type YamlExample } from "./docs-yaml.logic";
import { buildKindRegistry, type KindRegistry } from "./gitops-kind-registry.logic";

type StrategyEntry = Parameters<StrategyRegistry["register"]>[0];
type CollectorEntry = Parameters<CollectorRegistryStore["register"]>[0];

/** The health-check strategies and collectors every plugin registers. */
function healthCheckParts({ captured }: { captured: Captured }) {
  const strategies = new Map<string, StrategyEntry>();
  const collectors = new Map<string, CollectorEntry>();
  for (const { pluginId, arg } of captured.calls) {
    if (!isRecord(arg) || typeof arg.id !== "string") continue;
    const owner = testPluginMetadata({ pluginId });
    const key = `${pluginId}.${arg.id}`;
    if (Array.isArray(arg.supportedPlugins) && typeof arg.execute === "function") {
      collectors.set(key, { collector: arg as unknown as CollectorEntry["collector"], owner });
    } else if (typeof arg.createClient === "function" && isRecord(arg.config)) {
      strategies.set(key, { strategy: arg as unknown as StrategyEntry["strategy"], owner });
    }
  }
  return { strategies: [...strategies.values()], collectors: [...collectors.values()] };
}

const captured = await captureRegistrations({
  root: path.join(import.meta.dir, ".."),
  afterPluginsReady: true,
});
const { contributions } = sortCalls(captured);
const parts = healthCheckParts({ captured });
const kindRegistry: KindRegistry = buildKindRegistry(parts);

/** The payload fields every trigger declares, by event id. Outcomes are left out. */
const payloadFields = new Map<string, Set<string>>(
  contributions.flatMap(({ pluginId, triggers = [], entityTriggers = [] }) =>
    [...triggers, ...entityTriggers].flatMap(({ id, payloadSchema }) =>
      payloadSchema instanceof z.ZodObject
        ? [[`${pluginId}.${id}`, new Set(Object.keys(payloadSchema.shape))] as const]
        : [],
    ),
  ),
);

/**
 * Payload fields an example reads that none of its triggers declares. They
 * render empty at run time, so nothing else reports them.
 */
function undeclaredPayloadFields(partial: Record<string, unknown>): string[] {
  const { triggers } = partial;
  if (!Array.isArray(triggers)) return [];
  const known = triggers.map((trigger: unknown) =>
    isRecord(trigger) ? payloadFields.get(String(trigger.event)) : undefined,
  );
  if (known.includes(undefined)) return [];
  const read = JSON.stringify(partial).matchAll(/trigger\.payload\.(\w+)/g);
  return [...new Set([...read].map(([, field = ""]) => field))]
    .filter((field) => !known.some((fields) => fields?.has(field)))
    .map((field) => `no trigger of this example has the payload field ${field}`);
}

async function automationProblems(partial: Record<string, unknown>): Promise<string[]> {
  const definition = {
    name: "Example",
    triggers: [{ event: "healthcheck.system_degraded" }],
    actions: [{ action: "automation.log", config: { message: "Example" } }],
    ...partial,
  };
  // The definition is strict where a template is not: an unknown key is a typo.
  const parsed = AutomationDefinitionSchema.safeParse(definition);
  if (!parsed.success) {
    return parsed.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`);
  }
  const unknown = Object.keys(partial).filter(
    (key) => !(key in AutomationDefinitionSchema.shape),
  );
  if (unknown.length > 0) return [`unknown keys: ${unknown.join(", ")}`];
  const result = await validateTemplateContributions({
    templates: [
      {
        pluginId: "docs",
        template: {
          id: "example",
          label: "Example",
          description: "Example",
          category: "Example",
          definition: parsed.data,
        },
      },
    ],
    contributions,
  });
  return [
    ...undeclaredPayloadFields(partial),
    ...result.invalid.flatMap(({ issues }) =>
      issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`),
    ),
    ...result.unavailable.map(({ missing }) => `no plugin registers ${missing.join(", ")}`),
  ];
}

async function manifestProblems(content: string): Promise<string[]> {
  const result = await validateManifest({
    content,
    kindRegistry,
    lookupProvenance: async () => [],
    lookupDetached: async () => [],
    secretExists: async () => true,
  });
  return [...result.issues, ...result.documents.flatMap((document) => document.issues)]
    .filter(
      (issue) =>
        // A document may refer to one the page does not show.
        issue.code !== "reference-unresolved" &&
        (issue.severity === "error" || issue.code === "unknown-field"),
    )
    .map((issue) => `${issue.path}: ${issue.message}`);
}

/** Why the real validators refuse an example. */
async function yamlProblems(example: YamlExample): Promise<string[]> {
  switch (example.kind) {
    case "invalid": {
      return [example.problem];
    }
    case "automation": {
      return automationProblems(example.definition);
    }
    case "manifest": {
      return manifestProblems(example.yaml);
    }
    case "check": {
      const { strategy, config, collectors } = example;
      return manifestProblems(
        JSON.stringify({
          apiVersion: CHECKSTACK_API_VERSION,
          kind: "Healthcheck",
          metadata: { name: "example" },
          spec: { strategy, intervalSeconds: 60, config, ...(collectors ? { collectors } : {}) },
        }),
      );
    }
    case "assertions": {
      const parsed = AssertionSetInputSchema.safeParse(example.rules);
      return parsed.success ? [] : parsed.error.issues.map((issue) => issue.message);
    }
    case "foreign":
    case "partial": {
      return [];
    }
  }
}

describe("YAML examples in the docs", () => {
  it("captures the real registries", () => {
    expect(parts.strategies.length).toBeGreaterThan(15);
    expect(parts.collectors.length).toBeGreaterThan(20);
    expect(contributions.length).toBeGreaterThan(10);
    expect(payloadFields.get("healthcheck.system_degraded")?.has("systemId")).toBe(true);
  });

  it("every example is accepted by the schemas it is written for", async () => {
    const hits: string[] = [];
    const counts: Record<string, number> = {};
    for (const { file, source } of readDocsPages()) {
      for (const block of readCodeBlocks({ source }).blocks) {
        if (block.language !== "yaml" && block.language !== "yml") continue;
        const example = classifyYaml(block);
        counts[example.kind] = (counts[example.kind] ?? 0) + 1;
        for (const problem of await yamlProblems(example)) {
          hits.push(`${file}:${block.line} ${problem}`);
        }
      }
    }
    expect(hits).toEqual([]);
    expect(counts.automation).toBeGreaterThan(30);
    expect(counts.manifest).toBeGreaterThan(15);
  }, 60_000);

  it("recognizes a wrong example", async () => {
    const check = (code: string) => yamlProblems(classifyYaml({ code, meta: "" }));
    expect(await check("actions:\n  - action: automation.log\n    config: { message: Hi }")).toEqual(
      [],
    );
    expect((await check("triggers:\n  - event: time.interval")).join()).toContain("time.interval");
    expect(
      (
        await check(
          "triggers:\n  - event: incident.created\nactions:\n  - action: automation.log\n    config: { message: '{{ trigger.payload.nope }}' }",
        )
      ).join(),
    ).toContain("payload field nope");
    expect((await check("trigger: healthcheck.system_degraded")).join()).toContain("trigger");
    expect(
      (
        await check(
          "actions:\n  - id: open\n    action: incident.create\n    config: { title: x, severity: warning, systemIds: [a] }",
        )
      ).join(),
    ).toContain("severity");
    expect((await check("spec:\n  healthcheck: []")).join()).toContain("healthcheck");
    expect((await check("a: [")).length).toBe(1);
    expect((await check("something: else")).join()).toContain("partial");
    expect(classifyYaml({ code: "something: else", meta: "partial" }).kind).toBe("partial");
    expect(classifyYaml({ code: "apiVersion: v1\nkind: Secret", meta: "" }).kind).toBe("foreign");
  });
});
