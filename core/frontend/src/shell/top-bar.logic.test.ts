import { describe, expect, it } from "bun:test";
import { sortTopBarActions } from "./top-bar.logic";

describe("sortTopBarActions", () => {
  it("puts notifications before account and orders by priority", () => {
    const sorted = sortTopBarActions({
      actions: [
        { id: "account", metadata: { position: "account" as const } },
        { id: "late", metadata: { position: "notifications" as const, priority: 5 } },
        { id: "bell", metadata: { position: "notifications" as const } },
      ],
    });
    expect(sorted.map((a) => a.id)).toEqual(["bell", "late", "account"]);
  });
});
