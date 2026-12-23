import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { useState } from "react";
import { fireEvent, render, waitFor } from "@testing-library/react";
import { MarkdownEditor, type MarkdownMentionOption } from "./MarkdownEditor";

/**
 * The `#` mention picker's highlight.
 *
 * This is the unit-level reproduction of an e2e flake: "the mention picker can
 * be navigated and chosen with the KEYBOARD" failed about one run in three
 * because the highlight was not on the first suggestion when the author pressed
 * ArrowDown. The cause was the pointer. The picker opens as a popover, and it
 * can appear UNDER a cursor the author never moved (they left it on the button
 * that opened the form). The browser delivers `mouseenter` for the option that
 * lands under that stationary pointer, and the picker honoured it - so the
 * highlight jumped onto a record the author never pointed at, and the next
 * ArrowDown/Enter then acted on the wrong row.
 *
 * The fix is to move the highlight only on a real `mousemove`. The first test
 * pins both halves of that: a `mouseenter` the author did not cause is ignored,
 * and a genuine pointer move still works.
 */

const OPTIONS: MarkdownMentionOption[] = [
  {
    key: "incident/a",
    label: "Alpha",
    description: "Incident - investigating",
    markdown: "[Alpha](checkstack:incident/a)",
  },
  {
    key: "incident/b",
    label: "Bravo",
    description: "Incident - investigating",
    markdown: "[Bravo](checkstack:incident/b)",
  },
  {
    key: "incident/c",
    label: "Charlie",
    description: "Incident - resolved",
    markdown: "[Charlie](checkstack:incident/c)",
  },
];

/** The `n`th option in the portaled listbox, as the browser would query it. */
function optionAt(index: number): HTMLElement {
  const options = document.querySelectorAll<HTMLElement>('[role="option"]');
  const option = options[index];
  if (!option) throw new Error(`no option at index ${index}`);
  return option;
}

/** The open picker's textarea. */
function field(): HTMLTextAreaElement {
  const textarea = document.querySelector("textarea");
  if (!textarea) throw new Error("no textarea");
  return textarea;
}

const selected = (index: number): boolean =>
  optionAt(index).getAttribute("aria-selected") === "true";

/**
 * Render the editor over a `See #` document and wait for the picker to open.
 * The caret sits just after the `#`, which is what triggers the search.
 *
 * The value is held in state so that choosing an option actually writes it back
 * (the editor is controlled), which is what the Enter test asserts on.
 */
async function renderOpenPicker(): Promise<void> {
  function Harness() {
    const [value, setValue] = useState("See #");
    return (
      <MarkdownEditor
        value={value}
        onValueChange={setValue}
        onMentionSearch={async () => OPTIONS}
      />
    );
  }

  const { container } = render(<Harness />);

  const textarea = container.querySelector("textarea") as HTMLTextAreaElement;
  textarea.focus();
  textarea.setSelectionRange(5, 5);
  fireEvent.keyUp(textarea, { key: "#" });

  await waitFor(() => {
    expect(selected(0)).toBe(true);
  });
}

describe("mention picker highlight", () => {
  it("ignores a mouseenter the author did not cause, and follows a real mousemove", async () => {
    await renderOpenPicker();

    expect(selected(0)).toBe(true);

    // The popover landed under a stationary cursor: the browser fires
    // `mouseenter` on the option now beneath it. No pointer movement happened,
    // so the highlight must stay on the first suggestion.
    fireEvent.mouseEnter(optionAt(2));
    expect(selected(0)).toBe(true);
    expect(selected(2)).toBe(false);

    // A genuine pointer move still moves the highlight.
    fireEvent.mouseMove(optionAt(2));
    expect(selected(2)).toBe(true);
    expect(selected(0)).toBe(false);
  });

  it("moves the highlight with ArrowDown and inserts the option it landed on", async () => {
    await renderOpenPicker();

    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(selected(1)).toBe(true);
    expect(selected(0)).toBe(false);

    fireEvent.keyDown(field(), { key: "Enter" });
    // Enter inserts the option the author navigated to, not the first.
    await waitFor(() => {
      expect(field().value).toContain("Bravo");
    });
  });

  it("steps onward from the option the pointer is on", async () => {
    await renderOpenPicker();

    fireEvent.mouseMove(optionAt(1));
    expect(selected(1)).toBe(true);

    fireEvent.keyDown(field(), { key: "ArrowDown" });
    expect(selected(2)).toBe(true);
    expect(selected(1)).toBe(false);

    fireEvent.keyDown(field(), { key: "ArrowUp" });
    expect(selected(1)).toBe(true);
  });
});
