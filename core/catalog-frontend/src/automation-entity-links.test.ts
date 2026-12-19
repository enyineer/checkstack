import { describe, expect, it } from "bun:test";
import { systemLinksFor } from "./automation-entity-links";

describe("systemLinksFor", () => {
  it("links the requested ids that are readable systems", () => {
    expect(
      systemLinksFor({
        systems: [
          { id: "sys-1", name: "checkout-api" },
          { id: "sys-2", name: "payments" },
        ],
        ids: ["sys-1", "OPS-12"],
      }),
    ).toEqual({
      "sys-1": { label: "checkout-api", href: "/systems/sys-1" },
    });
  });

  it("links nothing when no id is a system", () => {
    expect(systemLinksFor({ systems: [{ id: "sys-1", name: "a" }], ids: [] })).toEqual({});
  });
});
