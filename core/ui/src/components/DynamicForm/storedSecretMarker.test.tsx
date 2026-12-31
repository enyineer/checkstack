import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { useState } from "react";
import { act, fireEvent, render } from "@testing-library/react";
import {
  AUTOMATION_SECRET_MARKER_PREFIX,
  SECRET_CLEAR_SENTINEL,
} from "@checkstack/common";
import { DynamicForm } from "./DynamicForm";

/**
 * Type into a controlled input. Under Bun, react-dom is evaluated before the
 * DOM setup, so React detects a value change on keyup: focus first and finish
 * with a keyup (same quirk as CreateUserDialog.test.tsx).
 */
function typeInto(el: HTMLElement, value: string): void {
  act(() => {
    el.focus();
    fireEvent.focusIn(el);
  });
  fireEvent.change(el, { target: { value } });
  fireEvent.keyUp(el);
}

const MARKER = `${AUTOMATION_SECRET_MARKER_PREFIX}0f9c-token:token`;

const schema = {
  type: "object",
  properties: {
    token: {
      type: "string",
      "x-secret": true,
      "x-help": { summary: "The credential the receiver gave you." },
    },
  },
};

function Harness({
  initial,
  onValue,
}: {
  initial: Record<string, unknown>;
  onValue: (value: Record<string, unknown>) => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <DynamicForm
      onDefaultsFilled={() => {}}
      schema={schema}
      value={value}
      onValueChange={(next) => {
        setValue(next);
        onValue(next);
      }}
    />
  );
}

function setup() {
  const seen: Record<string, unknown>[] = [];
  const utils = render(
    <Harness initial={{ token: MARKER }} onValue={(v) => seen.push(v)} />,
  );
  const last = () => seen.at(-1)?.token;
  return { ...utils, last };
}

describe("SecretField with a stored-secret marker", () => {
  it("shows 'Stored secret' and never the marker text, and keeps x-help", () => {
    const { getByText, container, queryByRole } = setup();
    expect(getByText("Stored secret")).toBeTruthy();
    expect(container.innerHTML).not.toContain(AUTOMATION_SECRET_MARKER_PREFIX);
    expect(container.querySelector("input")).toBeNull();
    expect(queryByRole("button", { name: "Learn more: Token" })).toBeTruthy();
  });

  it("Clear writes the clear sentinel and Undo restores the marker", () => {
    const { getByRole, getByText, last } = setup();
    fireEvent.click(getByRole("button", { name: "Clear" }));
    expect(last()).toBe(SECRET_CLEAR_SENTINEL);
    fireEvent.click(getByText("Undo"));
    expect(last()).toBe(MARKER);
    expect(getByText("Stored secret")).toBeTruthy();
  });

  it("Replace shows an empty input; typing replaces, emptying keeps the stored secret", () => {
    const { getByRole, container, last, getByText } = setup();
    fireEvent.click(getByRole("button", { name: "Replace" }));
    const input = container.querySelector("input");
    expect(input?.value).toBe("");
    typeInto(input as HTMLInputElement, "new-token");
    expect(last()).toBe("new-token");
    typeInto(input as HTMLInputElement, "");
    expect(last()).toBe(MARKER);
    expect(container.innerHTML).not.toContain(AUTOMATION_SECRET_MARKER_PREFIX);
    fireEvent.click(getByText("Keep stored secret"));
    expect(getByText("Stored secret")).toBeTruthy();
  });

  it("a typed value still renders as a normal password input", () => {
    const { container, queryByText } = render(
      <DynamicForm onDefaultsFilled={() => {}} schema={schema} value={{ token: "typed" }} onValueChange={() => {}} />,
    );
    expect(container.querySelector("input")?.value).toBe("typed");
    expect(queryByText("Stored secret")).toBeNull();
  });
});
