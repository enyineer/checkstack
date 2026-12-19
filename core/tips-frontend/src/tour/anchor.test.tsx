import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { findAnchorElement, tourAnchor } from "./anchor";

describe("tour anchors", () => {
  it("spreads the data-tour attribute", () => {
    expect(tourAnchor("incident.create")).toEqual({
      "data-tour": "incident.create",
    });
  });

  it("finds an anchored element and ignores a missing one", () => {
    const { container } = render(
      <div>
        <button {...tourAnchor("demo.button")}>Go</button>
      </div>,
    );
    // happy-dom reports no layout boxes; the lookup still matches the attribute.
    for (const el of container.querySelectorAll("[data-tour]")) {
      Object.defineProperty(el, "getClientRects", { value: () => [1] });
    }
    expect(
      findAnchorElement({ anchor: "demo.button", root: container })?.tagName,
    ).toBe("BUTTON");
    expect(
      findAnchorElement({ anchor: "demo.missing", root: container }),
    ).toBeUndefined();
  });
});
