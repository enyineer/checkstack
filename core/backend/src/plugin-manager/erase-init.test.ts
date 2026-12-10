import { describe, expect, it } from "bun:test";
import { eraseInit } from "./types";

describe("eraseInit", () => {
  it("hands the loader-built deps to the typed init and afterPluginsReady", async () => {
    const seen: unknown[] = [];
    const erased = eraseInit({
      init: async (deps: { logger: string }) => {
        seen.push(deps.logger);
        return 42;
      },
      afterPluginsReady: async (deps) => {
        seen.push([deps.logger, deps.initResult]);
      },
    });
    const initResult = await erased.init({ logger: "log" });
    await erased.afterPluginsReady?.({ logger: "log", initResult });
    expect(seen).toEqual(["log", ["log", 42]]);
  });

  it("leaves afterPluginsReady undefined when the plugin declares none", () => {
    expect(eraseInit({ init: async () => {} }).afterPluginsReady).toBeUndefined();
  });

  it("does not compile an afterPluginsReady that disagrees with init's deps", () => {
    eraseInit({
      // @ts-expect-error -- afterPluginsReady expects a string `initResult`; init returns a number.
      init: async (_deps: { logger: string }) => 1,
      afterPluginsReady: async (deps: { logger: string; initResult: string }) => {
        void deps;
      },
    });
  });
});
