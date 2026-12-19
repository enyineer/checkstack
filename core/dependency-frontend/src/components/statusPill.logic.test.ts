import { describe, expect, test } from "bun:test";
import {
  impactTypeStatusKind,
} from "./statusPill.logic";

describe("impactTypeStatusKind", () => {
  test("critical -> down, degraded -> degraded, informational -> neutral", () => {
    expect(impactTypeStatusKind({ impactType: "critical" })).toBe("down");
    expect(impactTypeStatusKind({ impactType: "degraded" })).toBe("degraded");
    expect(impactTypeStatusKind({ impactType: "informational" })).toBe("neutral");
  });
});
