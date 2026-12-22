import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Chip } from "./Chip";
import { ListboxOption } from "./ListboxOption";

afterEach(cleanup);

describe("Chip", () => {
  it("is plain text without handlers", () => {
    const { container } = render(<Chip>prod</Chip>);
    expect(container.querySelector("button")).toBeNull();
    expect(container.textContent).toBe("prod");
  });

  it("removes through a named X button", () => {
    const onRemove = mock(() => {});
    const { getByRole } = render(<Chip onRemove={onRemove}>Team A</Chip>);
    fireEvent.click(getByRole("button", { name: "Remove Team A" }));
    expect(onRemove).toHaveBeenCalledTimes(1);
  });

  it("takes an explicit remove label for non-text children", () => {
    const { getByRole } = render(
      <Chip onRemove={() => {}} removeLabel="Remove filter status">
        <span>status</span>
      </Chip>,
    );
    expect(getByRole("button", { name: "Remove filter status" })).toBeTruthy();
  });

  it("is a toggle with aria-pressed when clickable", () => {
    const onClick = mock(() => {});
    const { getByRole } = render(
      <Chip onClick={onClick} selected>
        Errors
      </Chip>,
    );
    const toggle = getByRole("button", { name: "Errors" });
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(toggle);
    expect(onClick).toHaveBeenCalled();
  });

  it("renders the dashed add affordance without a pressed state", () => {
    const { getByRole } = render(
      <Chip variant="dashed" onClick={() => {}}>
        Add team
      </Chip>,
    );
    const add = getByRole("button", { name: "Add team" });
    expect(add.getAttribute("aria-pressed")).toBeNull();
    expect(add.className).toContain("border-dashed");
  });

  it("keeps the label toggle and the remove button separate", () => {
    const { getAllByRole } = render(
      <Chip onClick={() => {}} onRemove={() => {}}>
        Mine
      </Chip>,
    );
    expect(getAllByRole("button")).toHaveLength(2);
  });
});

describe("ListboxOption", () => {
  it("is an option that selects on mouse down without stealing focus", () => {
    const onSelect = mock(() => {});
    const { getByRole } = render(
      <div role="listbox" aria-label="Systems">
        <ListboxOption id="o1" onSelect={onSelect} description="Production">
          db-1
        </ListboxOption>
      </div>,
    );
    const option = getByRole("option", { name: /db-1/ });
    const notPrevented = fireEvent.mouseDown(option);
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(notPrevented).toBe(false);
  });

  it("exposes selected, active and disabled states", () => {
    const onSelect = mock(() => {});
    const { getByRole } = render(
      <div role="listbox" aria-label="x">
        <ListboxOption selected active disabled onSelect={onSelect}>
          one
        </ListboxOption>
      </div>,
    );
    const option = getByRole("option");
    expect(option.getAttribute("aria-selected")).toBe("true");
    expect(option.getAttribute("aria-disabled")).toBe("true");
    expect(option.getAttribute("data-active")).toBe("true");
    fireEvent.mouseDown(option);
    expect(onSelect).not.toHaveBeenCalled();
  });
});
