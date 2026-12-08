import { describe, expect, it } from "bun:test";
import { accessApiKeyFor } from "./RightPanel";

// Regression: the shell mounts before the auth plugin replaces the hook-free
// AccessApi stub. Panel components keyed on this value remount on the swap
// instead of crashing the shell with "Rendered more hooks than during the
// previous render".
describe("accessApiKeyFor", () => {
  it("is stable for the same AccessApi instance", () => {
    const api = {};
    expect(accessApiKeyFor({ accessApi: api })).toBe(
      accessApiKeyFor({ accessApi: api }),
    );
  });

  it("changes when the AccessApi instance is replaced", () => {
    const stub = {};
    const real = {};
    expect(accessApiKeyFor({ accessApi: stub })).not.toBe(
      accessApiKeyFor({ accessApi: real }),
    );
  });
});
