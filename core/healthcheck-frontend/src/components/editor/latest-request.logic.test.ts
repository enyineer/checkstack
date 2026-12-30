import { describe, expect, it } from "bun:test";
import { createLatestRequest } from "./latest-request.logic";

describe("createLatestRequest", () => {
  it("applies the newest request only, however late an older one answers", async () => {
    const run = createLatestRequest();
    const applied: string[] = [];
    const errors: unknown[] = [];
    const first = Promise.withResolvers<string>();
    const second = Promise.withResolvers<string>();
    const handlers = {
      onLoaded: (value: string) => applied.push(value),
      onError: (error: unknown) => errors.push(error),
    };
    const older = run({ load: () => first.promise, ...handlers });
    const newer = run({ load: () => second.promise, ...handlers });
    second.resolve("dns");
    await newer;
    first.resolve("website");
    await older;
    expect(applied).toEqual(["dns"]);
    expect(errors).toEqual([]);
  });

  it("reports a failure of the newest request", async () => {
    const run = createLatestRequest();
    const errors: unknown[] = [];
    await run({
      load: () => Promise.reject(new Error("offline")),
      onLoaded: () => {},
      onError: (error) => errors.push(error),
    });
    expect(errors).toHaveLength(1);
  });
});
