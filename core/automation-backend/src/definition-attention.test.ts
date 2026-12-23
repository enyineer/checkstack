import { describe, expect, it } from "bun:test";
import { z } from "zod";
import {
  defineNumericStateTrigger,
  numericStatePayloadFields,
} from "@checkstack/automation-backend-api";
import { defineHook } from "@checkstack/common";
import { createActionRegistry } from "./action-registry";
import { createTriggerRegistry } from "./trigger-registry";
import { collectDefinitionIssues } from "./validate-definition";
import { ProblemStorySchema } from "@checkstack/problems-common";
import {
  attentionReasons,
  buildStory,
  capFactValue,
  describeIssue,
  loadAttention,
  reportDefinitionAttention,
  summaryToReasons,
  type BrokenHandle,
} from "./definition-attention";

/**
 * A definition written by v0.149.0 that names `p95LatencyMs` on a numeric
 * trigger. The platform no longer accepts it on save (the check result has no
 * such field), and it never fired. It has no successor to rewrite it to:
 * `latencyMs` is one run's latency, `p95` is a statistic over a window, so a
 * silent rewrite would change what the automation means. It is reported.
 */
const V0149_P95_DEFINITION = {
  name: "Slow checks",
  triggers: [{ event: "demo.numeric", config: { field: "p95LatencyMs", above: 500 } }],
  actions: [],
};
const FINE_DEFINITION = {
  name: "Fine",
  triggers: [{ event: "demo.numeric", config: { field: "latencyMs", above: 500 } }],
  actions: [],
};

const checkPayload = z.object({
  systemId: z.string(),
  latencyMs: z.number().optional(),
  ...numericStatePayloadFields,
});
const checkCompleted = defineHook({
  id: "demo.check.completed",
  version: 1,
  description: "A check completed.",
  payload: checkPayload,
});

function validator() {
  const triggerRegistry = createTriggerRegistry();
  triggerRegistry.register(
    defineNumericStateTrigger({
      id: "numeric",
      label: "Numeric",
      category: "Test",
      hook: checkCompleted,
      payloadSchema: checkPayload,
      readField: ({ payload }) => payload.latencyMs ?? null,
      describeInvalidField: ({ field }) =>
        field === "latencyMs" ? undefined : `No field "${field}".`,
    }),
    { pluginId: "demo" },
  );
  const deps = { triggerRegistry, actionRegistry: createActionRegistry() };
  return (definition: unknown) => collectDefinitionIssues(definition, deps);
}

/** A problem store in memory: what is open, what was reported. */
function fakeHandle() {
  const open = new Map<string, { summary: string | null }>();
  const reports: Array<{ condition: string; automationId: string }> = [];
  const handle: BrokenHandle = {
    dedupeKeyOf: ({ key }) => key.automationId,
    findActiveMany: async (keys) =>
      new Map(
        keys.flatMap((key) =>
          open.has(key.automationId)
            ? [[key.automationId, { summary: open.get(key.automationId)!.summary }]]
            : [],
        ),
      ) as never,
    report: async (input) => {
      reports.push({ condition: input.condition, automationId: input.key.automationId });
      if (input.condition === "bad") open.set(input.key.automationId, { summary: input.summary ?? null });
      else open.delete(input.key.automationId);
      return { problemId: "p", href: "/p", state: null };
    },
  };
  return { handle, open, reports };
}
const logger = { warn: () => {} };

describe("saying what is wrong in plain words", () => {
  it("names the place in the words of the editor", () => {
    expect(
      describeIssue({
        issue: { path: ["triggers", 0, "config", "field"], message: 'No field "p95LatencyMs".' },
      }),
    ).toBe('When 1: No field "p95LatencyMs".');
    expect(describeIssue({ issue: { path: ["actions", 2, "config"], message: "Unknown action" } })).toBe(
      "Step 3: Unknown action.",
    );
    expect(describeIssue({ issue: { path: [], message: "Bad." } })).toBe("Automation: Bad.");
  });

  it("a long reason still makes a story the problem store accepts", () => {
    const long = `When 1: No field "p95LatencyMs". Available fields: ${"latencyMs, ".repeat(60)}`;
    const story = buildStory({ automationId: "a1", automationName: "Slow", reasons: [long] });
    const parsed = ProblemStorySchema.safeParse(story);
    expect(parsed.success).toBe(true);
    expect(capFactValue({ text: long })).toHaveLength(200);
  });

  it("lists each thing once and caps a long list", () => {
    const issue = { path: ["triggers", 0], message: "x" };
    expect(attentionReasons({ issues: [issue, issue] })).toHaveLength(1);
    const many = Array.from({ length: 14 }, (_, i) => ({ path: ["actions", i], message: "bad" }));
    const reasons = attentionReasons({ issues: many });
    expect(reasons).toHaveLength(11);
    expect(reasons.at(-1)).toBe("4 more problems of the same kind.");
  });
});

describe("a stored automation that can never resolve", () => {
  it("is reported without anyone opening the editor, and a fine one is not", async () => {
    const { handle, open } = fakeHandle();
    const result = await reportDefinitionAttention({
      rows: [
        { id: "old", name: "Slow checks", definition: V0149_P95_DEFINITION },
        { id: "ok", name: "Fine", definition: FINE_DEFINITION },
      ],
      check: validator(),
      handle,
      logger,
    });
    expect(result).toEqual({ checked: 2, broken: 1, cleared: 0 });
    expect([...open.keys()]).toEqual(["old"]);
    expect(summaryToReasons({ summary: open.get("old")!.summary })).toEqual([
      'When 1: No field "p95LatencyMs".',
    ]);
  });

  it("uses the validator the editor uses: the same issues, not a second opinion", async () => {
    const check = validator();
    const issues = await check(V0149_P95_DEFINITION);
    expect(issues.map((issue) => issue.message)).toEqual(['No field "p95LatencyMs".']);
  });

  it("is idempotent, and closes the problem once the definition is fixed", async () => {
    const { handle, open, reports } = fakeHandle();
    const row = { id: "old", name: "Slow checks", definition: V0149_P95_DEFINITION };
    await reportDefinitionAttention({ rows: [row], check: validator(), handle, logger });
    await reportDefinitionAttention({ rows: [row], check: validator(), handle, logger });
    expect(open.size).toBe(1);
    const fixed = await reportDefinitionAttention({
      rows: [{ ...row, definition: FINE_DEFINITION }],
      check: validator(),
      handle,
      logger,
    });
    expect(fixed.cleared).toBe(1);
    expect(open.size).toBe(0);
    // A fine automation with nothing open sends nothing at all.
    reports.length = 0;
    await reportDefinitionAttention({
      rows: [{ ...row, definition: FINE_DEFINITION }],
      check: validator(),
      handle,
      logger,
    });
    expect(reports).toEqual([]);
  });

  it("one automation that cannot be checked does not stop the others", async () => {
    const { handle, open } = fakeHandle();
    const check = validator();
    await reportDefinitionAttention({
      rows: [
        { id: "boom", name: "Boom", definition: "explode" },
        { id: "old", name: "Slow checks", definition: V0149_P95_DEFINITION },
      ],
      check: async (definition) => {
        if (definition === "explode") throw new Error("registry not ready");
        return check(definition);
      },
      handle,
      logger,
    });
    expect([...open.keys()]).toEqual(["old"]);
  });
});

describe("reading it back for a list", () => {
  it("answers for a page of automations from the shared problem store", async () => {
    const { handle } = fakeHandle();
    await reportDefinitionAttention({
      rows: [{ id: "old", name: "Slow checks", definition: V0149_P95_DEFINITION }],
      check: validator(),
      handle,
      logger,
    });
    const found = await loadAttention({ ids: ["old", "ok"], handle });
    expect([...found.keys()]).toEqual(["old"]);
    expect(found.get("old")!.reasons).toEqual(['When 1: No field "p95LatencyMs".']);
    expect((await loadAttention({ ids: [], handle })).size).toBe(0);
  });
});
