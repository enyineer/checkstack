import { describe, expect, it } from "bun:test";
import {
  findReferences,
  flowStepsSchema,
  replaceReferences,
  validateFlowSteps,
  type FlowStep,
} from "./flow-model";

function request(partial: Partial<Extract<FlowStep, { type: "request" }>> & { id: string }): FlowStep {
  return { type: "request", name: partial.id, method: "GET", url: "https://x.test", ...partial };
}

describe("references", () => {
  it("finds step and env references", () => {
    expect(
      findReferences({ text: "a ${{ steps.login.token }} b ${{env.KEY}} ${{ secrets.X }}" }),
    ).toEqual([
      { kind: "step", stepId: "login", variable: "token", raw: "${{ steps.login.token }}" },
      { kind: "env", name: "KEY", raw: "${{env.KEY}}" },
    ]);
  });

  it("replaces references, encoding substituted values and leaving unknown ones", () => {
    const text = "/u/${{ steps.a.id }}/${{ steps.a.missing }}";
    expect(
      replaceReferences({
        text,
        resolve: (ref) => (ref.kind === "step" && ref.variable === "id" ? "a b/c" : undefined),
        encode: encodeURIComponent,
      }),
    ).toBe("/u/a%20b%2Fc/${{ steps.a.missing }}");
  });
});

describe("validateFlowSteps", () => {
  it("accepts a reference to an earlier step's variable", () => {
    const steps = [
      request({ id: "login", extract: [{ from: "jsonPath", expression: "$.t", variable: "token" }] }),
      request({ id: "me", headers: [{ name: "Authorization", value: "Bearer ${{ steps.login.token }}" }] }),
    ];
    expect(validateFlowSteps({ steps })).toEqual([]);
    expect(flowStepsSchema.safeParse(steps).success).toBe(true);
  });

  it("rejects duplicate ids, forward and unknown references and secrets", () => {
    const issues = validateFlowSteps({
      steps: [
        request({ id: "a", url: "https://x.test/${{ steps.b.v }}" }),
        request({ id: "b", extract: [{ from: "header", expression: "x", variable: "v" }] }),
        request({ id: "b", url: "https://x.test/${{ steps.a.nope }}", body: "${{ secrets.PW }}" }),
      ],
    });
    const messages = issues.map((issue) => issue.message).join("\n");
    expect(messages).toContain('"b", which does not run before');
    expect(messages).toContain('Step id "b" is used twice');
    expect(messages).toContain('extracts no variable "nope"');
    expect(messages).toContain("env.NAME");
  });

  it("rejects a bad step id and an empty list", () => {
    expect(flowStepsSchema.safeParse([request({ id: "Bad-Id" })]).success).toBe(false);
    expect(flowStepsSchema.safeParse([]).success).toBe(false);
  });
});
