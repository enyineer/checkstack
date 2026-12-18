import { describe, expect, test } from "bun:test";
import { pageOpenedPayloadSchema } from "./hooks";

const base = {
  pageId: "p1",
  systemId: "s1",
  problemId: null,
  title: "Checkout is down",
  userIds: ["alice"],
};

describe("oncall.page.opened payload", () => {
  test("accepts every source of today", () => {
    for (const source of ["problem", "manual", "automation"]) {
      expect(pageOpenedPayloadSchema.parse({ ...base, source }).source).toBe(
        source,
      );
    }
  });

  test("tolerates a source a newer release adds: a queued delivery still parses on an older pod", () => {
    const parsed = pageOpenedPayloadSchema.parse({
      ...base,
      source: "schedule-handoff",
    });
    expect(parsed.source).toBe("schedule-handoff");
  });

  test("an empty or absurd source is still refused", () => {
    expect(
      pageOpenedPayloadSchema.safeParse({ ...base, source: "" }).success,
    ).toBe(false);
    expect(
      pageOpenedPayloadSchema.safeParse({ ...base, source: "x".repeat(41) })
        .success,
    ).toBe(false);
  });
});
