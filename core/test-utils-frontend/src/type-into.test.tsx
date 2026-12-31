import "./setup";
import { describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { useState } from "react";
import { typeInto } from "./type-into";

function Form({ onSubmit }: { onSubmit: (name: string) => void }) {
  const [name, setName] = useState("");
  return (
    <>
      <label htmlFor="name">Name</label>
      <input id="name" value={name} onChange={(event) => setName(event.target.value)} />
      <button type="button" onClick={() => onSubmit(name)}>
        Save
      </button>
    </>
  );
}

describe("typeInto", () => {
  it("reaches the component's state, not only the field", () => {
    const submitted: string[] = [];
    const view = render(<Form onSubmit={(name) => submitted.push(name)} />);
    typeInto({ element: view.getByLabelText("Name"), value: "First item" });
    fireEvent.click(view.getByRole("button", { name: "Save" }));
    expect(submitted).toEqual(["First item"]);
    cleanup();
  });
});
