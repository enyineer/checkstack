import { describe, expect, it } from "bun:test";
import { cacheNotice, cacheStateText } from "./cacheWording.logic";

const local = {
  distributed: false,
  persistent: false,
  stats: true,
  listEntries: true,
};

describe("cacheNotice", () => {
  it("warns for any cache that is not shared, whatever its id", () => {
    const notice = cacheNotice({ capabilities: local, unavailableReason: undefined });
    expect(notice?.tone).toBe("warning");
    expect(notice?.title).toBe("Each server has its own cache");
  });

  it("says nothing for a shared cache, or while nothing is known", () => {
    expect(
      cacheNotice({ capabilities: { ...local, distributed: true }, unavailableReason: undefined }),
    ).toBeUndefined();
    expect(cacheNotice({ capabilities: undefined, unavailableReason: undefined })).toBeUndefined();
  });

  it("puts a missing cache first, so there is never a second box", () => {
    const notice = cacheNotice({ capabilities: local, unavailableReason: "It is not installed." });
    expect(notice?.tone).toBe("danger");
    expect(notice?.details).toBe("It is not installed.");
  });
});

describe("cacheStateText", () => {
  it("counts the entries, and leaves out a number the cache cannot give", () => {
    expect(cacheStateText({ stats: { keyCount: 1234 } })).toBe("Working, 1,234 entries");
    expect(cacheStateText({ stats: { keyCount: 1 } })).toBe("Working, 1 entry");
    expect(cacheStateText({ stats: { keyCount: null } })).toBe("Working");
  });
});
