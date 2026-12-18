import { describe, expect, test } from "bun:test";
import { pageStepJobId } from "./jobs";

describe("page step job ids", () => {
  test("are deterministic per step and contain no colon (BullMQ refuses custom ids with one)", () => {
    const id = pageStepJobId({
      pageId: "0b5e5c0e-1111-2222-3333-444455556666",
      kind: "timeout",
      level: 2,
      cycle: 1,
    });
    expect(id).toBe("timeout-0b5e5c0e-1111-2222-3333-444455556666-1-2");
    expect(id).not.toContain(":");
    expect(
      pageStepJobId({ pageId: "p", kind: "notify", level: 0, cycle: 0 }),
    ).not.toBe(
      pageStepJobId({ pageId: "p", kind: "timeout", level: 0, cycle: 0 }),
    );
  });
});
