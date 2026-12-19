import { describe, expect, it } from "bun:test";
import { dialogWrapperClass } from "./dialogAnchor";

describe("dialogWrapperClass", () => {
  it("centres vertically by default", () => {
    const classes = dialogWrapperClass({ anchor: "center" });
    expect(classes).toContain("items-center");
    expect(classes).not.toContain("items-start");
  });

  it("pins a top-anchored dialog to the top so late content cannot move its controls", () => {
    const classes = dialogWrapperClass({ anchor: "top" });
    expect(classes).toContain("items-start");
    expect(classes).not.toContain("items-center");
  });
});
