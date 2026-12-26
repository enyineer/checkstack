import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Disclosure } from "./Disclosure";

afterEach(() => cleanup());

describe("Disclosure", () => {
  it("lets the summary go below a long label instead of squeezing it", () => {
    // Regression: "1 failing" stood on two lines beside a long label.
    const view = render(<Disclosure label="A long label" summary="1 failing" />);
    expect(view.getByText("1 failing").parentElement?.className).toContain("flex-wrap");
  });

  it("is closed by default with a real aria-expanded and resolvable aria-controls", () => {
    const view = render(<Disclosure label="More options">panel</Disclosure>);
    const trigger = view.getByRole("button", { name: /More options/ });
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
    expect(view.queryByText("panel")).toBeNull();
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("true");
    expect(
      document.getElementById(trigger.getAttribute("aria-controls") ?? ""),
    ).not.toBeNull();
    fireEvent.click(trigger);
    expect(trigger.getAttribute("aria-expanded")).toBe("false");
  });

  it("controlled: reports the next state and follows the prop", () => {
    const onOpenChange = mock(() => {});
    const view = render(
      <Disclosure label="L" open={false} onOpenChange={onOpenChange}>
        p
      </Disclosure>,
    );
    fireEvent.click(view.getByRole("button"));
    expect(onOpenChange).toHaveBeenCalledWith(true);
    expect(view.getByRole("button").getAttribute("aria-expanded")).toBe(
      "false",
    );
    view.rerender(
      <Disclosure label="L" open onOpenChange={onOpenChange}>
        p
      </Disclosure>,
    );
    expect(view.getByRole("button").getAttribute("aria-expanded")).toBe("true");
  });
});
