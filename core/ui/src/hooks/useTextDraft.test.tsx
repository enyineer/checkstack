import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useTextDraft } from "./useTextDraft";

function NumberField({ onStored }: { onStored: (value: number | undefined) => void }) {
  const [value, setValue] = useState<number | undefined>();
  const typed = useTextDraft<number | undefined>({
    value,
    toText: (stored) => (stored === undefined ? "" : String(stored)),
    parse: (text) => (text === "" ? undefined : Number(text)),
    onValueChange: (next) => {
      setValue(next);
      onStored(next);
    },
  });
  return (
    <>
      <input value={typed.text} onChange={(event) => typed.setText(event.target.value)} onBlur={typed.settle} />
      <button onClick={() => setValue(7)}>undo</button>
    </>
  );
}

function renderField() {
  const stored: Array<number | undefined> = [];
  const view = render(<NumberField onStored={(value) => stored.push(value)} />);
  return { input: view.container.querySelector("input")!, stored, view };
}

/** Each key is added to what the input shows, as a person types. */
function type(input: HTMLInputElement, text: string) {
  for (const key of text) {
    act(() => {
      input.focus();
      fireEvent.focusIn(input);
    });
    fireEvent.change(input, { target: { value: input.value + key } });
    fireEvent.keyUp(input);
  }
}

describe("useTextDraft", () => {
  afterEach(cleanup);

  it("keeps what was typed while it stores the parsed value", () => {
    const { input, stored } = renderField();
    type(input, "0.05");
    expect(input.value).toBe("0.05");
    expect(stored.at(-1)).toBe(0.05);
  });

  it("shows the stored value after it changed elsewhere, and on blur", () => {
    const { input, view } = renderField();
    type(input, "1.0");
    expect(input.value).toBe("1.0");
    fireEvent.blur(input);
    expect(input.value).toBe("1");
    type(input, "2");
    fireEvent.click(view.getByText("undo"));
    expect(input.value).toBe("7");
  });
});
