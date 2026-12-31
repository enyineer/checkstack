import { describe, expect, it } from "bun:test";
import type { CheckStep } from "@checkstack/healthcheck-browser-common";
import { applyText, changeMatcher, describeSyntaxError, expectedKind, isPattern, textOfStep } from "./check-edit.logic";

const visible: CheckStep = {
  id: "check_signin",
  type: "check",
  matcher: "toBeVisible",
  target: { role: "button", name: "Sign in", fallbacks: [{ css: "#go" }] },
};

describe("form and text stay in sync", () => {
  it("prints the step as a Playwright line", () => {
    expect(textOfStep({ step: visible })).toEqual({
      text: "expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()",
    });
  });

  it("round-trips: edited text updates the step and keeps its id and fallbacks", () => {
    const edit = applyText({
      step: visible,
      text: "await expect(page.getByRole('button', { name: 'Sign in' })).not.toBeVisible();",
    });
    if (!edit.ok) throw new Error("should parse");
    expect(edit.step).toMatchObject({ id: "check_signin", matcher: "toBeVisible", not: true });
    expect(edit.step.target?.fallbacks).toEqual([{ css: "#go" }]);
    const printed = textOfStep({ step: edit.step });
    expect("text" in printed && printed.text).toBe("expect(page.getByRole('button', { name: 'Sign in' })).not.toBeVisible()");
  });

  it("turns a page expectation into a page check without a target", () => {
    const edit = applyText({ step: visible, text: "expect(page).toHaveURL(/dashboard/)" });
    if (!edit.ok) throw new Error("should parse");
    expect(edit.step.target).toBeUndefined();
    expect(edit.step.expected).toEqual({ regex: "dashboard" });
  });

  it("reports the column of a syntax error and leaves the step alone", () => {
    const edit = applyText({ step: visible, text: "expect(page.getByRole('button')).toBeVisble()" });
    expect(edit.ok).toBe(false);
    if (!edit.ok) expect(describeSyntaxError({ error: edit.error })).toMatch(/^Column \d+: /);
  });
});

describe("changeMatcher", () => {
  it("drops the target for a page matcher and asks for text", () => {
    const next = changeMatcher({ step: visible, matcher: "toHaveURL" });
    expect(next.target).toBeUndefined();
    expect(next.expected).toBe("");
  });

  it("adds a target when moving to an element matcher and a count for toHaveCount", () => {
    const page: CheckStep = { id: "c", type: "check", matcher: "toHaveTitle", expected: "Home" };
    const next = changeMatcher({ step: page, matcher: "toHaveCount" });
    expect(next.target).toBeDefined();
    expect(next.expected).toBe(1);
  });

  it("clears the expected value for matchers that take none", () => {
    const text: CheckStep = { id: "c", type: "check", matcher: "toHaveText", target: { css: "h1" }, expected: "Hi" };
    expect(changeMatcher({ step: text, matcher: "toBeHidden" }).expected).toBeUndefined();
  });

  it("knows what a matcher expects", () => {
    expect(expectedKind({ matcher: "toHaveCount" })).toBe("count");
    expect(expectedKind({ matcher: "toBeVisible" })).toBe("none");
    expect(isPattern({ step: { ...visible, matcher: "toHaveText", expected: { regex: "a" } } })).toBe(true);
  });
});
