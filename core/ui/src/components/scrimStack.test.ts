import { describe, expect, it } from "bun:test";
import { createScrimStack } from "./scrimStack";

describe("scrimStack", () => {
  it("veils the page once and the lower modals once, however deep the stack is", () => {
    const stack = createScrimStack();
    const closeEditor = stack.register("editor");
    const closePicker = stack.register("picker");
    expect([stack.veilOf("editor"), stack.veilOf("picker")]).toEqual(["base", "stacked"]);
    stack.register("confirm");
    expect(["editor", "picker", "confirm"].map((id) => stack.veilOf(id))).toEqual([
      "base",
      "none",
      "stacked",
    ]);
    closePicker();
    closeEditor();
    expect(stack.veilOf("confirm")).toBe("base");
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
    expect(stack.veilOf("a")).toBe("none");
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
