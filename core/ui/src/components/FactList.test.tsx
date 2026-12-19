import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { FactList } from "./FactList";

afterEach(cleanup);

describe("FactList", () => {
  it("renders each fact as a term and a description", () => {
    const { container } = render(
      <FactList facts={[{ label: "Depth", value: 12 }, { label: "Host", value: "db-1" }]} />,
    );
    expect([...container.querySelectorAll("dt")].map((n) => n.textContent)).toEqual(["Depth", "Host"]);
    expect([...container.querySelectorAll("dd")].map((n) => n.textContent)).toEqual(["12", "db-1"]);
  });

  it("skips null, undefined and false entries", () => {
    const { container } = render(
      <FactList facts={[null, undefined, false, { label: "Only", value: "one" }]} />,
    );
    expect(container.querySelectorAll("dt")).toHaveLength(1);
  });

  it("renders nothing inside the list when no fact is given", () => {
    const { container } = render(<FactList facts={[]} />);
    expect(container.querySelector("dl")?.children).toHaveLength(0);
  });
});
