import { describe, expect, it } from "bun:test";
import { healthCheckLinksFor } from "./automation-entity-links";

describe("healthCheckLinksFor", () => {
  it("names only the requested checks", () => {
    expect(
      healthCheckLinksFor({
        checks: [
          { id: "c1", name: "HTTP check" },
          { id: "c2", name: "Ping" },
        ],
        ids: ["c1", "gone"],
      }),
    ).toEqual({ c1: { label: "HTTP check", href: "/health-checks/c1" } });
  });
});
