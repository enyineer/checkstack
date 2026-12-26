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

describe("Chip on a touch screen", () => {
  it("grows its target, never its visible box", () => {
    const { getByRole } = render(<Chip onClick={() => {}}>+2 updates</Chip>);
    const chip = getByRole("button").className;
    expect(chip).toContain("[@media(pointer:coarse)]:after:min-h-11");
    expect(chip).not.toContain("[@media(pointer:coarse)]:min-h-11");
  });
});

describe("ListboxOption", () => {
  it("is an option that selects on click and never takes focus on mouse down", () => {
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
    expect(notPrevented).toBe(false);
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.click(option);
    expect(onSelect).toHaveBeenCalledTimes(1);
  });

  it("is keyboard reachable and operable with Enter and Space", () => {
    const onSelect = mock(() => {});
    const { getByRole } = render(
      <div role="listbox" aria-label="Systems">
        <ListboxOption onSelect={onSelect}>db-1</ListboxOption>
      </div>,
    );
    const option = getByRole("option");
    expect(option.tabIndex).toBe(0);
    fireEvent.keyDown(option, { key: "Enter" });
    fireEvent.keyDown(option, { key: " " });
    expect(onSelect).toHaveBeenCalledTimes(2);
  });

  it("managedFocus rows are not tab stops; trailing content renders", () => {
    const { getByRole, getByText } = render(
      <div role="listbox" aria-label="x">
        <ListboxOption managedFocus onSelect={() => {}} trailing={<kbd>K</kbd>}>
          one
        </ListboxOption>
      </div>,
    );
    expect(getByRole("option").tabIndex).toBe(-1);
    expect(getByText("K")).toBeTruthy();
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
    fireEvent.click(option);
    fireEvent.keyDown(option, { key: "Enter" });
    expect(onSelect).not.toHaveBeenCalled();
  });
});

describe("Chip trailingIcon", () => {
  it("stands beside the label, not inside its truncating line", () => {
    const { getByRole, getByTestId } = render(
      <Chip onClick={() => {}} trailingIcon={<svg data-testid="chevron" />}>
        3 systems
      </Chip>,
    );
    const slot = getByTestId("chevron").parentElement;
    expect(slot?.className).toContain("shrink-0");
    expect(slot?.getAttribute("aria-hidden")).toBe("true");
    expect(slot?.closest(".truncate")).toBeNull();
    expect(getByRole("button").textContent).toBe("3 systems");
  });
});
