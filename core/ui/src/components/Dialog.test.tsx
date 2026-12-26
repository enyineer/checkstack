import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "./Dialog";

afterEach(() => cleanup());

function bodyWrapper({ flush }: { flush: boolean }): HTMLElement {
  render(
    <Dialog open>
      <DialogContent flush={flush}>
        <DialogTitle>Title</DialogTitle>
      </DialogContent>
    </Dialog>,
  );
  const title = document.querySelector("h2");
  const wrapper = title?.parentElement;
  if (!wrapper) throw new Error("dialog body not rendered");
  return wrapper;
}

describe("DialogContent flush", () => {
  it("drops the padding and the focus-ring gutter so nothing overflows sideways", () => {
    const wrapper = bodyWrapper({ flush: true });
    expect(wrapper.className).not.toContain("-mx-2");
    expect(wrapper.parentElement?.className).toContain("p-0");
  });

  it("keeps the padded body with its gutter by default", () => {
    const wrapper = bodyWrapper({ flush: false });
    expect(wrapper.className).toContain("-mx-2");
    expect(wrapper.parentElement?.className).toContain("p-6");
  });
});

describe("stacked dialogs", () => {
  it("give the upper dialog its own veil over the lower one", () => {
    render(
      <>
        <Dialog open>
          <DialogContent>
            <DialogTitle>Editor</DialogTitle>
          </DialogContent>
        </Dialog>
        <Dialog open>
          <DialogContent>
            <DialogTitle>Confirm</DialogTitle>
          </DialogContent>
        </Dialog>
      </>,
    );
    const scrims = [...document.querySelectorAll("[data-scrim]")].map((el) =>
      el.getAttribute("data-scrim"),
    );
    expect(scrims).toEqual(["base", "stacked"]);
    for (const scrim of document.querySelectorAll("[data-scrim]")) {
      expect(scrim.className).toContain("bg-scrim");
    }
  });
});

describe("the space above the buttons", () => {
  it("comes from one place: the body gap, or the footer's own margin inside a form", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Title</DialogTitle>
          <DialogFooter>buttons</DialogFooter>
        </DialogContent>
      </Dialog>,
    );
    const footer = document.querySelector("[data-dialog-footer]");
    // Used to be `gap-6` plus `mt-4`: 40px of nothing above the line.
    expect(footer?.parentElement?.className).toContain("gap-6");
    expect(footer?.parentElement?.className).toContain("[&>[data-dialog-footer]]:mt-0");
    expect(footer?.className).toMatch(/(^|\s)mt-6(\s|$)/);
  });
});

describe("the space below the buttons", () => {
  it("is not given back by a form that spaces its children", () => {
    render(
      <Dialog open>
        <DialogContent>
          <DialogTitle>Title</DialogTitle>
          <form className="space-y-4">
            <DialogFooter>buttons</DialogFooter>
          </form>
        </DialogContent>
      </Dialog>,
    );
    // `space-y-4` also sets the bottom margin of every child, so a plain
    // `-mb-6` lost and an empty strip showed under the buttons.
    expect(document.querySelector("[data-dialog-footer]")?.className).toContain("!-mb-6");
  });
});

describe("the close button", () => {
  it("is the shared icon button, off while the dialog cannot be closed", () => {
    const view = render(
      <Dialog open>
        <DialogContent closeDisabled>
          <DialogTitle>Title</DialogTitle>
        </DialogContent>
      </Dialog>,
    );
    const close = view.getByRole("button", { name: "Close" });
    expect(close.className).toContain("size-8");
    expect(close.hasAttribute("disabled")).toBe(true);
  });
});
