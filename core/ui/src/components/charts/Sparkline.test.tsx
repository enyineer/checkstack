import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { Sparkline } from "./Sparkline";

const polylines = (container: HTMLElement) =>
  [...container.querySelectorAll("polyline")].map((p) => p.getAttribute("points"));

describe("Sparkline", () => {
  it("draws nothing for an empty series", () => {
    const { container } = render(<Sparkline values={[]} ariaLabel="empty" />);
    expect(polylines(container)).toEqual([]);
  });

  it("draws a lone sample as a zero-length (dot) segment", () => {
    const { container } = render(<Sparkline values={[5]} ariaLabel="one" />);
    const [only] = polylines(container);
    const [a, b] = (only ?? "").split(" ");
    expect(a).toBeTruthy();
    expect(a).toBe(b);
  });

  it("breaks the line at null gaps", () => {
    const { container } = render(
      <Sparkline values={[1, 2, null, 4, 5]} ariaLabel="gap" />,
    );
    expect(polylines(container)).toHaveLength(2);
  });

  it("renders an all-zero series as a flat centered line", () => {
    const { container } = render(<Sparkline values={[0, 0, 0]} ariaLabel="zero" />);
    const [only] = polylines(container);
    const ys = new Set((only ?? "").split(" ").map((pt) => pt.split(",")[1]));
    expect(ys.size).toBe(1);
  });

  it("uses the requested stroke width as screen pixels", () => {
    const { container } = render(
      <Sparkline values={[1, 2, 3]} strokeWidth={2} height={28} ariaLabel="w" />,
    );
    expect(container.querySelector("polyline")?.getAttribute("stroke-width")).toBe("2");
  });
});
