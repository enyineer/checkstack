import { describe, expect, it } from "bun:test";
import { toIncidentResource } from "./resource-name";

describe("toIncidentResource", () => {
  it("names an incident by its reference and title", () => {
    expect(toIncidentResource({ id: "i-1", number: 12, title: "Checkout errors" })).toEqual({
      id: "i-1",
      name: "INC-12 Checkout errors",
    });
  });
});
