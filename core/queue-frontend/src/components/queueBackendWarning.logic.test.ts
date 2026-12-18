import { describe, expect, it } from "bun:test";
import { queueBackendWarning } from "./queueBackendWarning.logic";

const base = {
  distributed: false,
  persistent: false,
  recurring: true,
  delay: true,
  priority: true,
};

describe("queueBackendWarning", () => {
  it("warns for any backend that declares it is not distributed, whatever its id", () => {
    const warning = queueBackendWarning({ capabilities: base });
    expect(warning?.title).toBe("Single-instance queue");
    expect(warning?.description).toContain("lost on restart");
  });

  it("does not claim jobs are lost for a persistent single-instance backend", () => {
    const warning = queueBackendWarning({
      capabilities: { ...base, persistent: true },
    });
    expect(warning?.description).not.toContain("lost on restart");
    expect(warning?.description).toContain("survive a restart");
  });

  it("does not warn for a distributed backend", () => {
    expect(
      queueBackendWarning({ capabilities: { ...base, distributed: true } }),
    ).toBeUndefined();
  });

  it("does not warn while no backend is selected yet", () => {
    expect(queueBackendWarning({ capabilities: undefined })).toBeUndefined();
  });
});
