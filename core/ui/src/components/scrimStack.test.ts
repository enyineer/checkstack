import { describe, expect, it } from "bun:test";
import { createScrimStack } from "./scrimStack";

describe("scrimStack", () => {
  it("tints only the oldest open overlay, so stacked modals do not darken twice", () => {
    const stack = createScrimStack();
    const closeEditor = stack.register("editor");
    stack.register("confirm");
    expect(stack.isTinted("editor")).toBe(true);
    expect(stack.isTinted("confirm")).toBe(false);
    closeEditor();
    expect(stack.isTinted("confirm")).toBe(true);
  });

  it("notifies subscribers and bumps the version on every change", () => {
    const stack = createScrimStack();
    let calls = 0;
    stack.subscribe(() => (calls += 1));
    const before = stack.version();
    const close = stack.register("a");
    close();
    expect(calls).toBe(2);
    expect(stack.version()).toBe(before + 2);
    expect(stack.isTinted("a")).toBe(false);
  });

  it("reports whether any modal is open", () => {
    const stack = createScrimStack();
    expect(stack.hasOpen()).toBe(false);
    const close = stack.register("a");
    expect(stack.hasOpen()).toBe(true);
    close();
    expect(stack.hasOpen()).toBe(false);
  });
});
