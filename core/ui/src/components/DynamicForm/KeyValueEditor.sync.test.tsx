import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { KeyValueEditor } from "./KeyValueEditor";
import { pairsToRecord, recordToPairs } from "./fieldHints.logic";

afterEach(() => cleanup());

/** As the form uses it: a record, turned into a new array on every render. */
function Harness() {
  const [value, setValue] = useState<Record<string, string> | undefined>({
    a: "1",
  });
  const [renders, setRenders] = useState(0);
  return (
    <>
      <KeyValueEditor
        id="kv"
        value={recordToPairs(value)}
        onValueChange={(pairs) => setValue(pairsToRecord(pairs))}
      />
      <button type="button" onClick={() => setRenders(renders + 1)}>
        rerender
      </button>
      <button type="button" onClick={() => setValue(undefined)}>
        reset
      </button>
    </>
  );
}

const click = (view: ReturnType<typeof render>, text: string) =>
  act(() => {
    fireEvent.click(view.getByText(text));
  });

describe("KeyValueEditor and its value", () => {
  it("keeps a half-typed row when the parent renders again", () => {
    const view = render(<Harness />);
    click(view, "Add item");
    click(view, "rerender");
    expect(view.getByLabelText("Key 2")).toBeTruthy();

    // Editing another row changes the stored record; the new row stays.
    act(() => {
      fireEvent.change(view.getByLabelText("Key 1"), {
        target: { value: "b" },
      });
    });
    click(view, "rerender");
    expect(view.getByLabelText("Key 2")).toBeTruthy();
  });

  it("follows a value changed from outside", () => {
    const view = render(<Harness />);
    click(view, "reset");
    expect(view.queryByLabelText("Key 1")).toBeNull();
  });
});
