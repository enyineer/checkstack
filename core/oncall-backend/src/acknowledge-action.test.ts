import { describe, expect, test } from "bun:test";
import { createAcknowledgePageAction } from "./acknowledge-action";

describe("the acknowledge button of a page", () => {
  test("is still needed only while the page is open", async () => {
    const action = createAcknowledgePageAction({
      isPageOpen: async ({ pageId }) => pageId === "open",
    });
    expect(await action.isStillNeeded?.({ params: { pageId: "open", systemId: "s" } })).toBe(
      true,
    );
    expect(await action.isStillNeeded?.({ params: { pageId: "closed", systemId: "s" } })).toBe(
      false,
    );
  });
});
