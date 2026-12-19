import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { NavBadge } from "./NavBadge";

describe("NavBadge (UX critic L8: one sidebar badge style)", () => {
  it("shows the count with its accessible name when docked", () => {
    const { getByLabelText } = render(
      <NavBadge count={3} status="down" label="3 open incidents" mode="docked" />,
    );
    expect(getByLabelText("3 open incidents").textContent).toBe("3");
  });

  it("renders nothing at zero", () => {
    const { container } = render(
      <NavBadge count={0} status="down" label="none" mode="docked" />,
    );
    expect(container.innerHTML).toBe("");
  });

  it("is a lone glyph on the rail", () => {
    const { getByRole } = render(
      <NavBadge count={3} status="down" label="3 open incidents" mode="rail" />,
    );
    expect(getByRole("img", { name: "3 open incidents" })).toBeTruthy();
  });
});
