import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { Button } from "./Button";
import { Chip } from "./Chip";
import { Disclosure } from "./Disclosure";
import { FormError } from "./FormError";
import { DropdownMenuItem } from "./Menu";
import { OptionCard, OptionCardGroup } from "./OptionCard";
import { Panel } from "./Panel";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import { RowButton } from "./RowButton";
import { RadioGroup, RadioGroupItem } from "./RadioGroup";
import { Subheading } from "./Subheading";

afterEach(cleanup);

describe("OptionCardGroup action mode", () => {
  it("cards are plain buttons that run onAction and never hold a selection", () => {
    const onAction = mock((_value: string) => {});
    const { getAllByRole, getByRole } = render(
      <OptionCardGroup ariaLabel="Widgets" mode="action" onAction={onAction}>
        <OptionCard value="a" title="Alpha" />
        <OptionCard value="b" title="Beta" />
      </OptionCardGroup>,
    );
    expect(getByRole("group", { name: "Widgets" })).toBeTruthy();
    const buttons = getAllByRole("button");
    expect(buttons[0]?.hasAttribute("aria-pressed")).toBe(false);
    expect(buttons[0]?.hasAttribute("aria-checked")).toBe(false);
    fireEvent.click(buttons[0]!);
    fireEvent.click(buttons[0]!);
    expect(onAction).toHaveBeenCalledTimes(2);
    expect(onAction).toHaveBeenLastCalledWith("a");
  });
});

describe("OptionCard descriptions and tab stops", () => {
  it("descriptionAs=description keeps the description out of the name", () => {
    const { getByRole } = render(
      <OptionCardGroup ariaLabel="x" value="a" onValueChange={() => {}}>
        <OptionCard value="a" title="HTTP" description="Checks a URL" descriptionAs="description" />
      </OptionCardGroup>,
    );
    const radio = getByRole("radio", { name: "HTTP" });
    expect(radio.getAttribute("aria-describedby")).toBeTruthy();
    expect(radio.textContent).toContain("Checks a URL");
  });

  it("descriptionAs=tooltip hides the description visually but keeps it as tooltip and description", () => {
    const { getByRole } = render(
      <OptionCardGroup ariaLabel="x" value="a" onValueChange={() => {}}>
        <OptionCard value="a" title="HTTP" description="Checks a URL" descriptionAs="tooltip" />
      </OptionCardGroup>,
    );
    const radio = getByRole("radio", { name: "HTTP" });
    expect(radio.getAttribute("title")).toBe("Checks a URL");
    expect(radio.querySelector(".sr-only")?.textContent).toBe("Checks a URL");
  });

  it("a group whose value matches none of its cards is still tabbable", () => {
    const { getAllByRole } = render(
      <OptionCardGroup ariaLabel="x" value="elsewhere" onValueChange={() => {}}>
        <OptionCard value="a" title="A" />
        <OptionCard value="b" title="B" />
      </OptionCardGroup>,
    );
    expect(getAllByRole("radio").map((radio) => radio.tabIndex)).toEqual([0, 0]);
  });

  it("with a matching value only that card is the tab stop", () => {
    const { getAllByRole } = render(
      <OptionCardGroup ariaLabel="x" value="b" onValueChange={() => {}}>
        <OptionCard value="a" title="A" />
        <OptionCard value="b" title="B" />
      </OptionCardGroup>,
    );
    expect(getAllByRole("radio").map((radio) => radio.tabIndex)).toEqual([-1, 0]);
  });
});

describe("Chip", () => {
  it("a click-only chip is a plain button, not a toggle", () => {
    const onClick = mock(() => {});
    const { getByRole } = render(<Chip onClick={onClick}>3 systems</Chip>);
    const button = getByRole("button", { name: "3 systems" });
    expect(button.hasAttribute("aria-pressed")).toBe(false);
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it("a chip with selected is a toggle", () => {
    const { getByRole } = render(
      <Chip onClick={() => {}} selected={false}>
        Errors
      </Chip>,
    );
    expect(getByRole("button").getAttribute("aria-pressed")).toBe("false");
  });

  it("can be a PopoverTrigger and takes a status tone on its icon and selected border", () => {
    const { getByRole } = render(
      <Popover>
        <PopoverTrigger asChild>
          <Chip>3 systems</Chip>
        </PopoverTrigger>
        <PopoverContent>x</PopoverContent>
      </Popover>,
    );
    expect(getByRole("button", { name: "3 systems" }).getAttribute("aria-expanded")).toBe("false");
    cleanup();
    const toned = render(
      <Chip tone="danger" selected onClick={() => {}} icon={<svg data-testid="i" />}>
        Error
      </Chip>,
    );
    expect(toned.getByRole("button").className).toContain("border-status-down");
    expect(toned.getByTestId("i").parentElement?.className).toContain("text-status-down-text");
  });
});

describe("RowButton", () => {
  it("is one button; selected marks it current", () => {
    const onClick = mock(() => {});
    const { getByRole } = render(
      <RowButton selected onClick={onClick}>
        Checkout <span>9/10</span>
      </RowButton>,
    );
    const row = getByRole("button");
    expect(row.getAttribute("aria-current")).toBe("true");
    fireEvent.click(row);
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe("small passthroughs", () => {
  it("Subheading forwards id and tabIndex", () => {
    const { getByRole } = render(
      <Subheading id="title-1" tabIndex={-1}>
        Chapter
      </Subheading>,
    );
    const heading = getByRole("heading", { name: "Chapter" });
    expect(heading.id).toBe("title-1");
    expect(heading.tabIndex).toBe(-1);
  });

  it("Panel can render as an article", () => {
    const { getByRole } = render(<Panel as="article">body</Panel>);
    expect(getByRole("article")).toBeTruthy();
  });

  it("RadioGroupItem takes an id", () => {
    const { getByRole } = render(
      <RadioGroup ariaLabel="x" value="a" onValueChange={() => {}}>
        <RadioGroupItem id="my-radio" value="a" label="A" />
      </RadioGroup>,
    );
    expect(getByRole("radio").id).toBe("my-radio");
  });

  it("Disclosure can be disabled", () => {
    const { getByRole } = render(
      <Disclosure label="Details" disabled>
        body
      </Disclosure>,
    );
    expect((getByRole("button") as HTMLButtonElement).disabled).toBe(true);
  });

  it("DropdownMenuItem forwards an aria-label", () => {
    const { getByRole } = render(<DropdownMenuItem ariaLabel="Delete payments">Delete</DropdownMenuItem>);
    expect(getByRole("menuitem", { name: "Delete payments" })).toBeTruthy();
  });

  it("Button link/inline with an icon is inline-flex", () => {
    const { getByRole } = render(
      <Button variant="link" size="inline">
        <svg />
        Retry
      </Button>,
    );
    expect(getByRole("button").className).toContain("has-[>svg]:inline-flex");
  });

  it("FormError live={false} is not an alert", () => {
    const { queryByRole, getByText } = render(<FormError live={false}>boom</FormError>);
    expect(queryByRole("alert")).toBeNull();
    expect(getByText("boom")).toBeTruthy();
    cleanup();
    expect(render(<FormError>boom</FormError>).getByRole("alert")).toBeTruthy();
  });
});
