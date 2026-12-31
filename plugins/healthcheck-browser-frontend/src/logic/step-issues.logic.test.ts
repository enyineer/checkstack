import { describe, expect, it } from "bun:test";
import type { BrowserStep } from "@checkstack/healthcheck-browser-common";
import { issuesByStep, variableGroupsBefore } from "./step-issues.logic";
import { SAMPLE_STEPS } from "./fixtures";

describe("issuesByStep", () => {
  it("has none for a healthy flow whose secret is bound", () => {
    expect(issuesByStep({ steps: SAMPLE_STEPS, issues: [], secretEnv: { PASSWORD: "${{ secrets.p }}" } }).size).toBe(0);
  });

  it("flags a step that uses an env name nothing binds", () => {
    const issues = issuesByStep({ steps: SAMPLE_STEPS, issues: [], secretEnv: {} });
    expect(issues.get(2)?.[0]).toContain("env.PASSWORD");
  });

  it("puts host issues on their step and keeps the path", () => {
    const issues = issuesByStep({
      steps: SAMPLE_STEPS,
      issues: [{ path: [1, "value"], message: "Too long" }],
      secretEnv: { PASSWORD: "x" },
    });
    expect(issues.get(1)).toEqual(["value: Too long"]);
  });

  it("flags references to steps that do not run before", () => {
    const steps: BrowserStep[] = [
      { id: "a", type: "goto", url: "https://x/{{ steps.later.value }}" },
      { id: "b", type: "extract", from: "title" },
    ];
    expect(issuesByStep({ steps, issues: [], secretEnv: {} }).size).toBe(0);
    const bad: BrowserStep[] = [{ id: "a", type: "goto", url: "https://x/${{ steps.later.value }}" }, steps[1]!];
    expect(issuesByStep({ steps: bad, issues: [], secretEnv: {} }).get(0)?.[0]).toContain("does not run before");
  });

  it("flags a sensitive fill that holds a literal", () => {
    const steps: BrowserStep[] = [{ id: "p", type: "fill", target: { label: "Password" }, value: "hunter2", sensitive: true }];
    expect(issuesByStep({ steps, issues: [], secretEnv: {} }).get(0)?.join(" ")).toContain("secret reference");
  });
});

describe("variableGroupsBefore", () => {
  it("lists what earlier steps expose", () => {
    const steps: BrowserStep[] = [
      { id: "read_total", type: "extract", from: "text", target: { css: ".total" }, variable: "total" },
      { id: "run", type: "script", code: "return 1;" },
      { id: "use", type: "goto", url: "https://x" },
    ];
    const groups = variableGroupsBefore({ steps, index: 2, titleOf: (step) => step.id });
    expect(groups.map((group) => [group.stepId, group.variables.map((variable) => variable.name)])).toEqual([
      ["read_total", ["total"]],
      ["run", ["result"]],
    ]);
    expect(variableGroupsBefore({ steps, index: 0, titleOf: (step) => step.id })).toEqual([]);
  });
});
