import { describe, expect, it } from "bun:test";
import {
  MASKED_VALUE,
  buildVariableSections,
  displayVariableValue,
  variableTemplateText,
} from "./step-variables-panel.logic";

describe("displayVariableValue", () => {
  it("always masks a sensitive variable, whatever its value", () => {
    expect(displayVariableValue({ value: "tok_123", sensitive: true })).toEqual({
      text: MASKED_VALUE,
      state: "masked",
    });
    expect(displayVariableValue({ value: "", sensitive: true }).text).toBe(MASKED_VALUE);
    expect(displayVariableValue({ value: undefined, sensitive: true }).state).toBe("unset");
  });

  it("never leaks a sensitive value into the text", () => {
    const shown = displayVariableValue({ value: { password: "hunter2" }, sensitive: true });
    expect(JSON.stringify(shown)).not.toContain("hunter2");
  });

  it("formats strings, numbers and objects, and truncates long text", () => {
    expect(displayVariableValue({ value: "ok" }).text).toBe("ok");
    expect(displayVariableValue({ value: 200 }).text).toBe("200");
    expect(displayVariableValue({ value: { a: 1 } }).text).toBe('{"a":1}');
    const long = displayVariableValue({ value: "x".repeat(500) });
    expect(long.text.length).toBe(120);
    expect(long.text.endsWith("…")).toBe(true);
  });

  it("says a variable is not set yet", () => {
    expect(displayVariableValue({ value: undefined })).toEqual({
      text: "not set yet",
      state: "unset",
    });
  });
});

describe("buildVariableSections", () => {
  it("lists variables per step with last values, skipping steps without any", () => {
    const sections = buildVariableSections({
      groups: [
        {
          stepId: "login",
          title: "Log in",
          variables: [
            { name: "token", sensitive: true },
            { name: "status", type: "number" },
          ],
        },
        { stepId: "wait", variables: [] },
        { stepId: "get-me", variables: [{ name: "id" }] },
      ],
      values: { login: { token: "abc", status: 200 } },
    });
    expect(sections.map((s) => s.stepId)).toEqual(["login", "get-me"]);
    expect(sections[0]!.title).toBe("Log in");
    expect(sections[1]!.title).toBe("get-me");
    expect(sections[0]!.rows.map((r) => [r.reference, r.text, r.state])).toEqual([
      ["steps.login.token", MASKED_VALUE, "masked"],
      ["steps.login.status", "200", "value"],
    ]);
    expect(sections[1]!.rows[0]!.reference).toBe('steps["get-me"].id');
    expect(sections[1]!.rows[0]!.state).toBe("unset");
  });

  it("wraps a reference for copying", () => {
    expect(variableTemplateText({ reference: "steps.login.token" })).toBe(
      "${{ steps.login.token }}",
    );
  });
});
