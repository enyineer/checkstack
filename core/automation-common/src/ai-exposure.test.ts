import { describe, expect, it } from "bun:test";
import { extractAiToolPlaceholders } from "@checkstack/common";
import { automationContract } from "./rpc-contract";
import {
  projectAutomationListForModel,
  projectAutomationTemplatesForModel,
  projectMigrationFailuresForModel,
  projectRunForModel,
  projectRunListForModel,
  projectSystemRunsForModel,
} from "./ai-projections";

interface Exposure {
  effect?: string;
  description?: string;
  handTool?: { id: string };
  exclude?: string;
  core?: boolean;
}

const procedures: Record<
  string,
  { "~orpc": { meta: { ai?: Exposure; userType?: string } } }
> = automationContract;

function exposureOf(key: string): Exposure | undefined {
  return procedures[key]["~orpc"].meta.ai;
}

/** Hand-authored tools in automation-backend/src/ai/. */
const HAND_AUTHORED_TOOLS = new Set([
  "automation.propose",
  "automation.update",
  "automation.testScript",
  "automation.listCapabilities",
  "automation.getCapabilitySchema",
]);

describe("automation-common AI exposure", () => {
  it("every procedure declares ai", () => {
    for (const key of Object.keys(procedures)) {
      expect(exposureOf(key), key).toBeDefined();
    }
  });

  it("exposed descriptions are calm prose with valid placeholders", () => {
    for (const key of Object.keys(procedures)) {
      const ai = exposureOf(key);
      if (!ai?.effect) continue;
      expect(ai.description?.trim().length, key).toBeGreaterThan(0);
      expect(ai.description, key).not.toContain("Read-only");
      for (const ref of extractAiToolPlaceholders({
        text: ai.description ?? "",
      })) {
        expect(ref.length).toBeGreaterThan(0);
      }
    }
  });

  it("maps effects for representative procedures", () => {
    expect(exposureOf("listAutomations")?.effect).toBe("read");
    expect(exposureOf("getRun")?.effect).toBe("read");
    expect(exposureOf("listRuns")?.effect).toBe("read");
    expect(exposureOf("toggleAutomation")?.effect).toBe("mutate");
    expect(exposureOf("manualRun")?.effect).toBe("mutate");
    expect(exposureOf("cancelRun")?.effect).toBe("destructive");
    expect(exposureOf("validateDefinition")?.effect).toBe("read");
    expect(exposureOf("renderTemplate")?.effect).toBe("read");
  });

  it("keeps the core set to the list entry point", () => {
    const core = Object.keys(procedures).filter((k) => exposureOf(k)?.core);
    expect(core).toEqual(["listAutomations"]);
  });

  it("every handTool target is a listed hand-authored tool", () => {
    for (const key of Object.keys(procedures)) {
      const covered = exposureOf(key)?.handTool?.id;
      if (covered) expect(HAND_AUTHORED_TOOLS.has(covered), key).toBe(true);
    }
  });

  it("has no excludes", () => {
    for (const key of Object.keys(procedures)) {
      expect(exposureOf(key)?.exclude, key).toBeUndefined();
    }
  });
});

describe("automation-common AI projections", () => {
  it("drops definitions from the automation list but keeps ids and a summary", () => {
    const out = projectAutomationListForModel({
      items: [
        {
          id: "a1",
          name: "A",
          definition: {
            triggers: [{ event: "incident.incident.created" }],
            actions: [{}, {}],
          },
        },
      ],
      total: 1,
    }) as { items: Array<Record<string, unknown>> };
    expect(out.items[0].id).toBe("a1");
    expect(out.items[0].definition).toBeUndefined();
    expect(out.items[0].definitionSummary).toEqual({
      triggers: ["incident.incident.created"],
      triggerCount: 1,
      actionCount: 2,
    });
  });

  it("returns unexpected shapes unchanged", () => {
    expect(projectAutomationListForModel("x")).toBe("x");
    expect(projectAutomationTemplatesForModel(undefined)).toBeUndefined();
    expect(projectMigrationFailuresForModel(1)).toBe(1);
  });

  it("strips template definitions and legacy provider configs", () => {
    const templates = projectAutomationTemplatesForModel({
      items: [{ id: "t", name: "T", definition: { big: true } }],
    }) as { items: Array<Record<string, unknown>> };
    expect(templates.items[0].definition).toBeUndefined();
    const failures = projectMigrationFailuresForModel({
      items: [{ id: "f", reason: "r", providerConfig: { token: "secret" } }],
    }) as { items: Array<Record<string, unknown>> };
    expect(failures.items[0].providerConfig).toBeUndefined();
    expect(failures.items[0].reason).toBe("r");
  });
});

describe("run projections", () => {
  const at = new Date("2026-01-01T00:00:00Z");
  const waiting = { id: "r1", status: "pending", startedAt: at, queuedAt: at };
  const done = { id: "r2", status: "success", startedAt: at };
  const shown = { id: "r1", status: "pending", queuedAt: at };

  it("gives no start time for a run that has not started, in any run read", () => {
    expect(projectRunListForModel({ items: [waiting, done], total: 2 })).toEqual({
      items: [shown, done],
      total: 2,
    });
    expect(projectRunForModel({ run: waiting, steps: [] })).toEqual({ run: shown, steps: [] });
    expect(
      projectSystemRunsForModel({ automations: [{ id: "a1", runs: [waiting, done] }] }),
    ).toEqual({ automations: [{ id: "a1", runs: [shown, done] }] });
  });

  it("returns unexpected shapes unchanged", () => {
    expect(projectRunListForModel("x")).toBe("x");
    expect(projectRunForModel(1)).toBe(1);
    expect(projectSystemRunsForModel(undefined)).toBeUndefined();
  });
});
