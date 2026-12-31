import { describe, expect, it } from "bun:test";
import type { StatusOrNeutral } from "@checkstack/common";
import { systemBadgeOrderClass } from "./system-badge-order";

const rank = (status: StatusOrNeutral): number =>
  Number(systemBadgeOrderClass({ status }).replace("order-", ""));

describe("systemBadgeOrderClass", () => {
  it("puts the most urgent status first", () => {
    expect(systemBadgeOrderClass({ status: "down" })).toBe("order-1");
    expect(rank("down")).toBeLessThan(rank("degraded"));
    expect(rank("degraded")).toBeLessThan(rank("maintenance"));
  });

  it("ranks neutral between no data and up", () => {
    expect(rank("neutral")).toBeGreaterThan(rank("nodata"));
    expect(rank("neutral")).toBeLessThan(rank("up"));
  });
});
