import "@checkstack/test-utils-frontend/setup";
import { typeInto } from "@checkstack/test-utils-frontend";
import { afterEach, describe, expect, it } from "bun:test";
import { useState } from "react";
import { cleanup, fireEvent, render } from "@testing-library/react";
import type { ConditionInput } from "@checkstack/automation-common";
import { ConditionEditor } from "./ConditionEditor";

function renderCondition(initial: { above?: number; below?: number }) {
  const current: { value: ConditionInput } = { value: "" };
  function Editor() {
    const [value, setValue] = useState<ConditionInput>({ numeric_state: { value: "x", ...initial } });
    current.value = value;
    return (
      <>
        <ConditionEditor
          value={value}
          onChange={setValue}
          variableNodes={[]}
          completionProvider={() => ({ replaceStart: 0, replaceEnd: 0, items: [] })}
          bare
          hideKindSelector
        />
        <button onClick={() => setValue({ numeric_state: { value: "x", ...initial } })}>undo</button>
      </>
    );
  }
  return { view: render(<Editor />), current };
}

describe("ConditionEditor: numeric condition", () => {
  afterEach(cleanup);

  it("stays 'below' while the number is replaced", () => {
    const { view, current } = renderCondition({ below: 95 });
    typeInto({ element: view.getByLabelText("Below"), value: "" });
    expect(view.queryByLabelText("Above")).toBeNull();
    typeInto({ element: view.getByLabelText("Below"), value: "90" });
    expect(current.value).toEqual({ numeric_state: { value: "x", above: undefined, below: 90 } });
  });

  it("stays 'between' while one side is empty, and follows an undo", () => {
    const { view } = renderCondition({ below: 95 });
    typeInto({ element: view.getByLabelText("Below"), value: "" });
    fireEvent.click(view.getByText("undo"));
    expect((view.getByLabelText("Below") as HTMLInputElement).value).toBe("95");
    view.unmount();
    const between = renderCondition({ above: 1, below: 5 }).view;
    typeInto({ element: between.getByLabelText("Above"), value: "" });
    expect(between.getByLabelText("Below")).toBeTruthy();
    expect(between.getByLabelText("Above")).toBeTruthy();
  });
});
