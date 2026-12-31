import { describe, expect, it } from "bun:test";
import {
  mergeCompletionFields,
  stepVariableCompletionFields,
  templateRefFor,
  type StepVariableGroup,
} from "./step-variables";
import { createTemplateCompletionProvider } from "./template-completion";

const groups: StepVariableGroup[] = [
  {
    stepId: "login",
    title: "Log in",
    variables: [
      { name: "token", type: "string", sensitive: true },
      { name: "status", type: "number" },
    ],
  },
  { stepId: "get-profile", variables: [{ name: "user.id" }] },
];

describe("stepVariableCompletionFields", () => {
  it("builds steps.<id>.<name> references with bracket notation where needed", () => {
    const fields = stepVariableCompletionFields({ groups });
    expect(fields.map((f) => f.templateRef)).toEqual([
      "steps.login.token",
      "steps.login.status",
      'steps["get-profile"]["user.id"]',
    ]);
    expect(fields[0]!.description).toBe('From step "Log in"');
  });

  it("shows last values as examples but never for sensitive variables", () => {
    const fields = stepVariableCompletionFields({
      groups,
      values: { login: { token: "s3cret", status: 200 } },
    });
    expect(fields[0]!.example).toBeUndefined();
    expect(fields[1]!.example).toBe("last run: 200");
  });

  it("truncates long example values", () => {
    const fields = stepVariableCompletionFields({
      groups: [{ stepId: "a", variables: [{ name: "b" }] }],
      values: { a: { b: "x".repeat(100) } },
    });
    expect(fields[0]!.example!.length).toBeLessThan(60);
    expect(fields[0]!.example!.endsWith("…")).toBe(true);
  });

  it("supports a custom namespace and merges sources", () => {
    expect(templateRefFor({ namespace: "vars", stepId: "a", name: "b" })).toBe(
      "vars.a.b",
    );
    const merged = mergeCompletionFields(
      stepVariableCompletionFields({ groups: [groups[0]!] }),
      [{ path: "secrets.api", templateRef: "secrets.api", type: "string" }],
    );
    expect(merged).toHaveLength(3);
  });
});

describe("step variables in a `${{ }}` template", () => {
  it("completes inside ${{ and re-reads a lazy source on every request", () => {
    let current = stepVariableCompletionFields({ groups: [groups[0]!] });
    const provider = createTemplateCompletionProvider({
      fields: () => current,
      filters: [],
      mode: "template",
    });
    const value = "Bearer ${{ steps.lo";
    const first = provider({ value, cursor: value.length });
    expect(first?.items.map((i) => i.label)).toEqual([
      "steps.login.token",
      "steps.login.status",
    ]);
    expect(first?.items[0]!.insertText).toBe("steps.login.token }}");

    current = stepVariableCompletionFields({ groups });
    const second = provider({ value: "${{ steps.get", cursor: 13 });
    expect(second?.items).toHaveLength(1);
  });
});
