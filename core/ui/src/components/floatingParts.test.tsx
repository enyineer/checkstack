import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import type * as React from "react";
import { cleanup, render } from "@testing-library/react";
import { Button } from "./Button";
import { CancelButton } from "./CancelButton";
import { Popover, PopoverContent, PopoverTrigger } from "./Popover";
import { Sheet, SheetBody, SheetContent, SheetTitle } from "./Sheet";
import { Toast } from "./Toast";

afterEach(cleanup);

describe("Toast", () => {
  it("lets a long address wrap, so the close button stays on the card", () => {
    const address = `https://${"a".repeat(200)}.example.com`;
    const view = render(<Toast id="t" message={address} duration={0} onDismiss={() => {}} />);
    const text = view.getByText(address);
    expect(text.className).toContain("min-w-0");
    expect(text.className).toContain("[overflow-wrap:anywhere]");
    // The shared icon button: 24px and the kit's focus ring.
    const dismiss = view.getByRole("button", { name: "Dismiss notification" });
    expect(dismiss.className).toContain("size-6");
    expect(dismiss.className).toContain("focus-visible:");
  });
});

describe("PopoverContent", () => {
  const open = (flush?: boolean, className?: string) => {
    const view = render(
      <Popover defaultOpen>
        <PopoverTrigger>Open</PopoverTrigger>
        <PopoverContent flush={flush} className={className}>
          content
        </PopoverContent>
      </Popover>,
    );
    return view.getByText("content").className.split(/\s+/);
  };

  it("is padded unless it is flush or brings its own padding", () => {
    expect(open()).toContain("p-3");
    cleanup();
    const flush = open(true);
    expect(flush).toContain("p-0");
    expect(flush).not.toContain("p-3");
    cleanup();
    const own = open(false, "p-1");
    expect(own).toContain("p-1");
    expect(own).not.toContain("p-3");
  });
});

describe("initial focus of a Sheet", () => {
  const mount = (body: React.ReactNode) =>
    render(
      <Sheet open>
        <SheetContent>
          <SheetTitle>Edit step</SheetTitle>
          <SheetBody>{body}</SheetBody>
        </SheetContent>
      </Sheet>,
    );

  it("is never a button that comes first, such as Delete", () => {
    const view = mount(
      <>
        <Button variant="ghost">Delete</Button>
        <input aria-label="Step name" />
      </>,
    );
    expect(document.activeElement).toBe(view.getByRole("dialog"));
  });

  it("is the first field when the sheet begins with one", () => {
    const view = mount(
      <>
        <a href="/docs">Docs</a>
        <input aria-label="Hidden" style={{ display: "none" }} />
        <input aria-label="Step name" />
        <Button>Delete</Button>
      </>,
    );
    expect(document.activeElement).toBe(view.getByLabelText("Step name"));
  });

  it("respects a field that focuses itself", () => {
    const view = mount(
      <>
        <Button>Delete</Button>
        <input aria-label="Search" autoFocus />
      </>,
    );
    expect(document.activeElement).toBe(view.getByLabelText("Search"));
  });
});

describe("CancelButton", () => {
  it("is outlined and says Cancel", () => {
    const view = render(<CancelButton />);
    expect(view.getByRole("button", { name: "Cancel" }).className).toContain("border");
  });
});
