import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { KeyValueEditor } from "./KeyValueEditor";

afterEach(() => cleanup());

describe("KeyValueEditor phone layout", () => {
  it("stacks the key above the value on a phone and puts them side by side from sm", () => {
    const view = render(
      <KeyValueEditor id="kv" value={[{ key: "A", value: "1" }]} onValueChange={() => {}} />,
    );
    const key = view.getByLabelText("Key 1");
    const pair = key.parentElement as HTMLElement;
    // flex-col below sm, a row from sm: a key and a value no longer share half a line on a phone.
    expect(pair.className).toContain("flex-col");
    expect(pair.className).toContain("sm:flex-row");
    // The "=" sign only makes sense side by side.
    const sign = [...pair.querySelectorAll("span")].find((node) => node.textContent === "=");
    expect(sign?.className).toContain("hidden");
    expect(sign?.className).toContain("sm:inline");
  });
});
