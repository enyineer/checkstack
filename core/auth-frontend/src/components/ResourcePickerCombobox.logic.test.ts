import { describe, expect, it } from "bun:test";
import { GRANT_SEARCH_PAGE_SIZE, grantSearchPage } from "./ResourcePickerCombobox.logic";

const results = Array.from({ length: GRANT_SEARCH_PAGE_SIZE + 3 }, (_, index) => ({
  id: `r${index}`,
  name: `Resource ${index}`,
}));

describe("grantSearchPage", () => {
  it("leaves already granted resources out before paging", () => {
    const page = grantSearchPage({ results, excludeIds: new Set(["r0", "r1", "r2"]), offset: 0 });
    expect(page.items).toHaveLength(GRANT_SEARCH_PAGE_SIZE);
    expect(page.items[0]?.id).toBe("r3");
    expect(page.hasMore).toBe(false);
  });

  it("pages through the remaining results", () => {
    const first = grantSearchPage({ results, excludeIds: new Set(), offset: 0 });
    expect(first.hasMore).toBe(true);
    const second = grantSearchPage({ results, excludeIds: new Set(), offset: GRANT_SEARCH_PAGE_SIZE });
    expect(second.items.map((item) => item.id)).toEqual(["r20", "r21", "r22"]);
    expect(second.hasMore).toBe(false);
  });
});
