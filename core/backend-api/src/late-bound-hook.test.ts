import { describe, expect, it, mock } from "bun:test";
import { createLateBoundHook } from "./late-bound-hook";

describe("createLateBoundHook", () => {
  it("does nothing until a callback is installed, then forwards the args", async () => {
    const hook = createLateBoundHook<{ id: string }>();
    await expect(hook.notify({ id: "a" })).resolves.toBeUndefined();
    const callback = mock(async (_args: { id: string }) => {});
    hook.set(callback);
    await hook.notify({ id: "b" });
    expect(callback).toHaveBeenCalledWith({ id: "b" });
    hook.set(undefined);
    await hook.notify({ id: "c" });
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("swallows a failing callback", async () => {
    const hook = createLateBoundHook();
    hook.set(async () => {
      throw new Error("cache down");
    });
    await expect(hook.notify()).resolves.toBeUndefined();
  });
});
