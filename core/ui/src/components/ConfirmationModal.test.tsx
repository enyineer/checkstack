import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { ConfirmationModal } from "./ConfirmationModal";

const noop = () => {};

afterEach(cleanup);

describe("ConfirmationModal message", () => {
  it("keeps a plain-text message in the dialog's description paragraph", () => {
    const view = render(
      <ConfirmationModal
        open
        onOpenChange={noop}
        onConfirm={noop}
        title="Delete check?"
        description="This cannot be undone."
      />,
    );
    const text = view.getByText("This cannot be undone.");
    expect(text.tagName).toBe("P");
  });

  it("renders a rich message in a div so block content is valid HTML", () => {
    const view = render(
      <ConfirmationModal
        open
        onOpenChange={noop}
        onConfirm={noop}
        title="Uninstall plugin?"
        description={
          <>
            <p>First paragraph</p>
            <ul>
              <li>Item</li>
            </ul>
          </>
        }
      />,
    );
    const paragraph = view.getByText("First paragraph");
    // A <p> or <ul> inside the description's <p> is invalid HTML and makes
    // React warn about nesting.
    expect(paragraph.parentElement?.tagName).toBe("DIV");
    expect(paragraph.parentElement?.closest("p")).toBeNull();
    // Still wired up as the dialog's accessible description.
    const dialog = view.getByRole("dialog");
    const description = paragraph.parentElement;
    expect(description?.id).toBeTruthy();
    expect(dialog.getAttribute("aria-describedby")).toBe(description?.id ?? "");
  });
});

describe("ConfirmationModal states", () => {
  it("leaves no empty description when there is no message", () => {
    const view = render(<ConfirmationModal open onOpenChange={noop} onConfirm={noop} title="Discard?" />);
    expect(view.getByText("Discard?").nextElementSibling).toBeNull();
  });

  it("while running: names the action with a spinner, and nothing closes it", () => {
    const onClose = mock(() => {});
    const view = render(
      <ConfirmationModal
        open
        pending
        onOpenChange={onClose}
        onConfirm={noop}
        title="Delete Payments?"
        confirmLabel="Delete team"
        pendingLabel="Deleting..."
      />,
    );
    const button = view.getByRole("button", { name: "Deleting..." });
    expect(button.querySelector("svg")).not.toBeNull();
    expect(button.hasAttribute("disabled")).toBe(true);
    expect(view.queryByText("Processing...")).toBeNull();
    // Every button is off, so the dialog holds the focus: no raw browser outline.
    expect(view.getByRole("dialog").className).toContain("outline-none");
    expect(view.getByRole("button", { name: "Close" }).hasAttribute("disabled")).toBe(true);
    fireEvent.keyDown(view.getByRole("dialog"), { key: "Escape" });
    expect(onClose).not.toHaveBeenCalled();
  });

  it("falls back to the action's own label while running", () => {
    const view = render(
      <ConfirmationModal open pending onOpenChange={noop} onConfirm={noop} title="Uninstall x?" confirmLabel="Uninstall" />,
    );
    expect(view.getByRole("button", { name: "Uninstall" })).toBeTruthy();
  });

  it("puts the main button last and focuses staying when that is the main answer", () => {
    const view = render(
      <ConfirmationModal
        open
        onOpenChange={noop}
        onConfirm={noop}
        title="Discard changes?"
        confirmLabel="Discard changes"
        cancelLabel="Keep editing"
        tone="warning"
        mainAction="cancel"
      />,
    );
    const stay = view.getByRole("button", { name: "Keep editing" });
    const leave = view.getByRole("button", { name: "Discard changes" });
    expect(leave.nextElementSibling).toBe(stay);
    expect(stay.className).toContain("bg-primary");
    expect(leave.className).toContain("border-status-down");
    expect(document.activeElement).toBe(stay);
  });
});
