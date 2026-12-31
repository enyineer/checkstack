import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { StatTile } from "./StatTile";

afterEach(cleanup);

describe("StatTile", () => {
  it("shows the figure in the normal typeface with digits of equal width", () => {
    const { getByText } = render(<StatTile label="Waiting" value={12} note="Oldest: 3 minutes" />);
    const figure = getByText("12").closest("[class*=numeric]");
    expect(figure).not.toBeNull();
    expect(figure!.className).not.toContain("font-mono");
    expect(getByText("Oldest: 3 minutes")).toBeDefined();
  });

  it("has a frame of its own only when it stands alone", () => {
    const { container, rerender } = render(<StatTile label="Waiting" value={12} />);
    expect((container.firstElementChild as HTMLElement).className).toContain("bg-card");
    rerender(<StatTile variant="plain" label="Waiting" value={12} />);
    expect((container.firstElementChild as HTMLElement).className).not.toContain("border");
  });
});
