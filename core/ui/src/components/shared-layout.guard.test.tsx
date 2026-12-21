import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { Plus } from "lucide-react";
import { Button } from "./Button";
import { DialogFooter, DialogHeader } from "./Dialog";
import { SegmentedControl } from "./SegmentedControl";
import { LinksEditor } from "./LinksEditor";
import { confirmationVariantStyles } from "./ConfirmationModal";

afterEach(() => cleanup());

/**
 * Guards for shared-layout bugs found in the pre-1.0 visual QA. Each pins the
 * class a regression would have to remove.
 */
describe("shared layout guards", () => {
  it("Button neutralizes a caller's legacy mr-2 on its icon (one icon gap)", () => {
    const view = render(
      <Button>
        <Plus className="mr-2 h-4 w-4" />
        New
      </Button>,
    );
    expect(view.getByRole("button").className).toContain("[&>svg]:!m-0");
  });

  it("DialogHeader is left-aligned on a phone (icon rows stay left)", () => {
    const view = render(<DialogHeader>Title</DialogHeader>);
    const className = (view.container.firstElementChild as HTMLElement).className;
    expect(className).toContain("text-left");
    expect(className).not.toContain("text-center");
  });

  it("DialogFooter buttons never touch when stacked on a phone", () => {
    const view = render(<DialogFooter>x</DialogFooter>);
    expect((view.container.firstElementChild as HTMLElement).className).toMatch(/(^|\s)gap-2(\s|$)/);
  });

  it("SegmentedControl keeps its natural width inside a grid or column parent", () => {
    const view = render(
      <div className="grid">
        <SegmentedControl
          ariaLabel="Kind"
          value="a"
          onValueChange={() => {}}
          options={[
            { value: "a", label: "A" },
            { value: "b", label: "B" },
          ]}
        />
      </div>,
    );
    const className = view.getByRole("group").className;
    expect(className).toContain("w-fit");
    expect(className).toContain("justify-self-start");
  });

  it("only danger and warning confirmations wear a warning triangle", () => {
    expect(confirmationVariantStyles.info.Icon).not.toBe(confirmationVariantStyles.danger.Icon);
    expect(confirmationVariantStyles.danger.Icon).toBe(confirmationVariantStyles.warning.Icon);
  });

  it("LinksEditor offers an Add link button, not an always-open form", () => {
    const view = render(
      <LinksEditor links={[]} onAdd={() => {}} onRemove={() => {}} />,
    );
    expect(view.getByRole("button", { name: "Add link" })).toBeTruthy();
    expect(view.container.querySelector("input")).toBeNull();
    expect(view.container.textContent).not.toContain("Hotlinks");
  });
});
