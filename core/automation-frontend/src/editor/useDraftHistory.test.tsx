import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { coalesceKeyFor, currentCoalesceKey, useDraftHistory } from "./useDraftHistory";

/** A tiny editor: a text field, an "add" button, and undo / redo buttons. */
const Harness: React.FC = () => {
  const [draft, setDraft] = React.useState({ text: "", items: 0 });
  const history = useDraftHistory({
    snapshot: draft,
    restore: setDraft,
    shortcutsEnabled: true,
  });
  return (
    <div>
      <input
        aria-label="text"
        value={draft.text}
        onChange={(event) => {
          history.record();
          setDraft({ ...draft, text: event.target.value });
        }}
      />
      <button
        type="button"
        onClick={() => {
          history.record();
          setDraft({ ...draft, items: draft.items + 1 });
        }}
      >
        add
      </button>
      <button type="button" disabled={!history.canUndo} onClick={history.undo}>
        undo
      </button>
      <button type="button" disabled={!history.canRedo} onClick={history.redo}>
        redo
      </button>
      <button type="button" onClick={history.reset}>
        reset
      </button>
      <output>{`${draft.text}|${draft.items}`}</output>
    </div>
  );
};

/** See TriggerFilterField.test.tsx: focus + change + keyup reaches onChange. */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const output = () => document.querySelector("output")?.textContent;

describe("useDraftHistory", () => {
  afterEach(() => cleanup());

  it("coalesces a typing burst and undoes it in one step", () => {
    const { getByLabelText, getByText } = render(<Harness />);
    const input = getByLabelText("text") as HTMLInputElement;
    typeInto(input, "h");
    typeInto(input, "he");
    typeInto(input, "hey");
    // A real click starts with pointerdown, which ends the typing burst.
    act(() => {
      fireEvent.pointerDown(getByText("add"));
      getByText("add").click();
    });
    expect(output()).toBe("hey|1");

    act(() => getByText("undo").click());
    expect(output()).toBe("hey|0");
    act(() => getByText("undo").click());
    expect(output()).toBe("|0");
    expect((getByText("undo") as HTMLButtonElement).disabled).toBe(true);

    act(() => getByText("redo").click());
    act(() => getByText("redo").click());
    expect(output()).toBe("hey|1");
  });

  it("handles Ctrl+Z / Ctrl+Shift+Z outside text fields", () => {
    const { getByText } = render(<Harness />);
    const add = getByText("add");
    act(() => add.click());
    act(() => add.click());
    expect(output()).toBe("|2");

    act(() => {
      fireEvent.keyDown(add, { key: "z", ctrlKey: true });
    });
    expect(output()).toBe("|1");
    act(() => {
      fireEvent.keyDown(add, { key: "z", metaKey: true, shiftKey: true });
    });
    expect(output()).toBe("|2");
    act(() => {
      fireEvent.keyDown(add, { key: "z", ctrlKey: true });
    });
    act(() => {
      fireEvent.keyDown(add, { key: "y", ctrlKey: true });
    });
    expect(output()).toBe("|2");
  });

  it("leaves Ctrl+Z to a focused text field", () => {
    const { getByLabelText, getByText } = render(<Harness />);
    act(() => getByText("add").click());
    const input = getByLabelText("text");
    act(() => {
      fireEvent.keyDown(input, { key: "z", ctrlKey: true });
    });
    expect(output()).toBe("|1");
  });

  it("reset forgets every step", () => {
    const { getByText } = render(<Harness />);
    act(() => getByText("add").click());
    act(() => getByText("reset").click());
    expect((getByText("undo") as HTMLButtonElement).disabled).toBe(true);
  });

  it("gives each text field its own stable coalescing key", () => {
    const { getByLabelText, getByText } = render(<Harness />);
    const input = getByLabelText("text");
    const first = coalesceKeyFor(input);
    expect(first).toBeDefined();
    expect(coalesceKeyFor(input)).toBe(first);
    expect(coalesceKeyFor(getByText("add"))).toBeUndefined();
  });

  it("ends a typing burst on a click even while the field keeps focus", () => {
    const { getByLabelText, getByText } = render(<Harness />);
    const input = getByLabelText("text");
    typeInto(input, "a");
    expect(currentCoalesceKey()).toBe(coalesceKeyFor(input));
    act(() => {
      fireEvent.pointerDown(getByText("add"));
    });
    expect(currentCoalesceKey()).toBeUndefined();
  });
});
