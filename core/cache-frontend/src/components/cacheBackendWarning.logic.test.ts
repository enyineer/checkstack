import { describe, expect, it } from "bun:test";
import { cacheBackendWarning } from "./cacheBackendWarning.logic";

const local = {
  distributed: false,
  persistent: false,
  stats: true,
  listEntries: true,
};

describe("cacheBackendWarning", () => {
  it("warns for any backend that declares it is not distributed, whatever its id", () => {
    expect(cacheBackendWarning({ capabilities: local })?.title).toContain(
      "single instance only",
    );
  });

  it("does not warn for a distributed backend", () => {
    expect(
      cacheBackendWarning({ capabilities: { ...local, distributed: true } }),
    ).toBeUndefined();
  });

  it("does not warn while no backend is selected yet", () => {
    expect(cacheBackendWarning({ capabilities: undefined })).toBeUndefined();
  });
});
