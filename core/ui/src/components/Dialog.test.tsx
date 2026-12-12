import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { Dialog, DialogContent, DialogTitle } from "./Dialog";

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
  it("tint the page once: only the bottom dialog's backdrop is coloured", () => {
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
    expect(scrims).toEqual(["tinted", "clear"]);
    const tinted = document.querySelector('[data-scrim="tinted"]');
    expect(tinted?.className).toContain("bg-scrim");
  });
});
