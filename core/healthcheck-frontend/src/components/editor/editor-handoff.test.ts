import { describe, expect, it } from "bun:test";
import type { ResultEnvelope } from "@checkstack/common";
import { NO_STAGED_SYSTEMS } from "../assignments/staged-systems.logic";
import { initialTestContextChoice, type EditorHandoff } from "./editor-handoff";

const sample: ResultEnvelope = { verdict: "passed", summary: "ok", sections: [] };

const base: EditorHandoff = {
  staged: NO_STAGED_SYSTEMS,
  results: [],
  expanded: ["what"],
  showAllIssues: true,
};

describe("initialTestContextChoice", () => {
  it("does not turn the last sample's context into the Test-as choice", () => {
    // Regression: a sample taken before a system was added ran with no
    // system; after "Save and start" the edit page showed "No system" although
    // the check now runs on one.
    const handoff: EditorHandoff = {
      ...base,
      test: { result: sample, testedAt: 1, testedRules: {}, fingerprint: "f", context: {} },
    };
    expect(initialTestContextChoice(handoff)).toBeUndefined();
  });

  it("keeps a context the person chose", () => {
    const handoff: EditorHandoff = { ...base, testContext: { systemId: "s1", environmentId: "e1" } };
    expect(initialTestContextChoice(handoff)).toEqual({ systemId: "s1", environmentId: "e1" });
  });

  it("has no choice without a handoff", () => {
    expect(initialTestContextChoice(undefined)).toBeUndefined();
  });
});
