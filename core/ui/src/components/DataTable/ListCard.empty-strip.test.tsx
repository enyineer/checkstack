import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { RowActionCluster } from "../RowActions";
import { ListCard } from "./ListCard";

/** A control that shows nothing to a reader who may not use it. */
const Hidden: React.FC = () => <></>;

describe("ListCard action strip", () => {
  it("is empty for the stylesheet when the row's own controls show nothing", () => {
    // `[&:has(>:empty)]:hidden` on the strip hides it, so the cluster must hold no element.
    const { container } = render(
      <RowActionCluster set={{ controls: <Hidden /> }} name="Row" labeled />,
    );
    expect(container.firstElementChild!.childNodes).toHaveLength(0);
  });

  it("carries the rule that hides an empty strip", () => {
    const { container } = render(
      <MemoryRouter>
        <ListCard
          row={{ id: "1" }}
          selected={false}
          columns={{ name: { text: () => "Row" }, actions: () => ({ controls: <Hidden /> }) }}
        />
      </MemoryRouter>,
    );
    const strip = [...container.querySelectorAll("div")].find((el) => el.className.includes("border-t"));
    expect(strip?.className).toContain("[&:has(>:empty)]:hidden");
  });
});
