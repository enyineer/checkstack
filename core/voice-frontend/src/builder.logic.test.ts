import { describe, expect, it } from "bun:test";
import { validateCallFlow, type FlowGraph } from "@checkstack/voice-common";
import { testNodeTypes } from "./flow-editor/test-support";
import {
  flowEditorIssues,
  insertVariable,
  isFlowDraftDirty,
  newFlowDraft,
  speechNotices,
  variablesFromProblem,
  withLanguage,
} from "./builder.logic";

const { catalog } = testNodeTypes();

describe("builder logic", () => {
  it("starts a new flow from the default call, which is valid and laid out", () => {
    const draft = newFlowDraft({ catalog });
    expect(validateCallFlow({ graph: draft.graph, catalog }).valid).toBe(true);
    expect(draft.graph.nodes.every((node) => node.position !== undefined)).toBe(
      true,
    );
    expect(
      isFlowDraftDirty({ draft, baseline: newFlowDraft({ catalog }) }),
    ).toBe(false);
    expect(
      isFlowDraftDirty({
        draft: { ...draft, name: "x" },
        baseline: newFlowDraft({ catalog }),
      }),
    ).toBe(true);
  });

  it("inserts a variable at the caret, replacing a selection", () => {
    expect(
      insertVariable({
        text: "On  now",
        selectionStart: 3,
        selectionEnd: 3,
        variable: "system.name",
      }),
    ).toEqual({
      text: "On {{system.name}} now",
      caret: 18,
    });
    expect(
      insertVariable({
        text: "Hello XXX",
        selectionStart: 6,
        selectionEnd: 9,
        variable: "since",
      }).text,
    ).toBe("Hello {{since}}");
    expect(
      insertVariable({
        text: "ab",
        selectionStart: 99,
        selectionEnd: 120,
        variable: "a",
      }).text,
    ).toBe("ab{{a}}");
  });

  it("turns validation issues into save blockers with anchors on the node", () => {
    const graph: FlowGraph = {
      entryNodeId: "g",
      nodes: [
        {
          id: "g",
          type: "voice.keypress",
          prompt: { en: "x" },
          keys: ["1"],
          timeoutSeconds: 5,
          maxRetries: 0,
        },
      ],
      edges: [],
    };
    const issues = validateCallFlow({ graph, catalog }).errors;
    const blockers = flowEditorIssues({ issues, name: "  " });
    expect(blockers[0]).toMatchObject({ section: "basics", anchor: "vc-name" });
    expect(
      blockers.some((b) => b.section === "flow" && b.anchor === "vc-node-g"),
    ).toBe(true);
    expect(blockers.some((b) => b.message.includes("acknowledge"))).toBe(true);
  });
});

describe("variablesFromProblem", () => {
  const now = new Date("2026-12-18T10:00:00Z");
  const problem = {
    id: "p1",
    title: "Checkout error rate high",
    summary: "12% of orders fail",
    severity: "error" as const,
    openedAt: new Date("2026-12-18T09:55:00Z"),
  };

  it("builds the variables a real call carries, with an error read as critical", () => {
    expect(variablesFromProblem({ problem, now })).toEqual({
      "problem.title": "Checkout error rate high",
      "problem.severity": "critical",
      "problem.summary": "12% of orders fail",
      since: "5 minutes ago",
    });
  });

  it("leaves out an absent summary and keeps other severities", () => {
    const variables = variablesFromProblem({
      problem: { ...problem, summary: null, severity: "warning" },
      now,
    });
    expect(variables["problem.summary"]).toBeUndefined();
    expect(variables["problem.severity"]).toBe("warning");
  });
});

describe("speechNotices", () => {
  const ready = {
    recognition: { available: true },
    assistant: { available: true },
  };

  it("says nothing while the status is unknown or everything is ready", () => {
    expect(speechNotices({ mode: "assistant", speech: undefined })).toEqual([]);
    expect(speechNotices({ mode: "assistant", speech: ready })).toEqual([]);
  });

  it("warns that callers use keys until speech recognition is enabled, with the reason", () => {
    const notices = speechNotices({
      mode: "keywords",
      speech: {
        ...ready,
        recognition: {
          available: false,
          reason: "The model is not installed.",
        },
      },
    });
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({
      tone: "warning",
      title: "Spoken answers are not enabled yet",
    });
    expect(notices[0]!.text).toContain("The model is not installed.");
    expect(notices[0]!.text).toContain("keys");
    expect(notices[0]!.steps.map(({ page, section }) => [page.id, section])).toEqual([
      ["voice", "speech"],
    ]);
  });

  it("mentions the missing AI connection only in assistant mode", () => {
    const speech = { ...ready, assistant: { available: false } };
    expect(speechNotices({ mode: "keywords", speech })).toEqual([]);
    expect(
      speechNotices({ mode: "assistant", speech }).map((n) => n.title),
    ).toEqual(["No AI connection"]);
  });

  it("points only at sections that exist (GH-31)", () => {
    const off = {
      recognition: { available: false },
      assistant: { available: false },
    };
    const steps = speechNotices({ mode: "assistant", speech: off }).flatMap(
      (notice) => notice.steps,
    );
    expect(steps.length).toBe(3);
    for (const { page, section } of steps)
      if (section !== undefined) expect(page.sections.map(({ id }) => id)).toContain(section);
  });
});

describe("what a new flow starts from", () => {
  it("offers the alert call in both languages, each in its own", () => {
    const german = newFlowDraft({ catalog, start: "alert-de" });
    expect(german.language).toBe("de");
    expect(JSON.stringify(german.graph)).toContain("Drücken Sie");
    expect(JSON.stringify(german.graph)).not.toContain('"en":');
    expect(newFlowDraft({ catalog }).language).toBe("en");
  });

  it("starts a blank flow in the chosen language", () => {
    const blank = newFlowDraft({ catalog, start: "blank", language: "de" });
    expect(blank.language).toBe("de");
    expect(JSON.stringify(blank.graph)).not.toContain('"en":');
  });

  it("swaps the texts of an untouched start with the language, never of an edited flow", () => {
    const draft = newFlowDraft({ catalog });
    const german = withLanguage({
      draft,
      language: "de",
      start: "alert-en",
      catalog,
    });
    expect(german.start).toBe("alert-de");
    expect(JSON.stringify(german.draft.graph)).toContain("Drücken Sie");
    const edited = {
      ...draft,
      graph: {
        ...draft.graph,
        nodes: draft.graph.nodes.map((node) =>
          node.id === draft.graph.entryNodeId
            ? { ...node, prompt: { en: "My own words" } }
            : node,
        ),
      },
    };
    const changed = withLanguage({
      draft: edited,
      language: "de",
      start: "alert-en",
      catalog,
    });
    expect(changed.draft.language).toBe("de");
    expect(changed.draft.graph).toEqual(edited.graph);
  });
});
