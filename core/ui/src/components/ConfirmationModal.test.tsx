import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";
import { ConfirmationModal } from "./ConfirmationModal";

const noop = () => {};

describe("ConfirmationModal message", () => {
  it("keeps a plain-text message in the dialog's description paragraph", () => {
    const view = render(
      <ConfirmationModal
        isOpen
        onClose={noop}
        onConfirm={noop}
        title="Delete check?"
        message="This cannot be undone."
      />,
    );
    const text = view.getByText("This cannot be undone.");
    expect(text.tagName).toBe("P");
  });

  it("renders a rich message in a div so block content is valid HTML", () => {
    const view = render(
      <ConfirmationModal
        isOpen
        onClose={noop}
        onConfirm={noop}
        title="Uninstall plugin?"
        message={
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
