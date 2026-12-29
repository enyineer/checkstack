import "@checkstack/test-dom-setup";
import { afterAll, afterEach, describe, expect, it, mock } from "bun:test";
import React from "react";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type { JsonSchema } from "./types";

// Monaco does not run here: a plain text area stands in for it.
import * as realEditor from "@checkstack/ui/code-editor";
const realEditorModule = { ...realEditor };
mock.module("@checkstack/ui/code-editor", () => ({
  ...realEditorModule,
  CodeEditor: ({ id, value, onValueChange }: { id: string; value: string; onValueChange: (next: string) => void }) => (
    <textarea data-testid={id} value={value} onChange={(event) => onValueChange(event.target.value)} />
  ),
}));
afterAll(() => {
  mock.module("@checkstack/ui/code-editor", () => realEditorModule);
});

const { DynamicForm } = await import("./DynamicForm");
const { loadAjv } = await import("./ajv-loader");

afterEach(cleanup);

const env = { type: "object", additionalProperties: { type: "string" } } as const;
const schema: JsonSchema = {
  type: "object",
  properties: {
    env,
    nested: { type: "object", properties: { labels: env } },
    steps: { type: "array", items: { type: "object" }, "x-field-kind": "test.not-registered" },
  },
};

async function type({ element, text }: { element: HTMLElement; text: string }): Promise<void> {
  await act(async () => {
    element.focus();
    fireEvent.focusIn(element);
    fireEvent.change(element, { target: { value: text } });
    fireEvent.keyUp(element);
  });
}

function setup(initial: Record<string, unknown>) {
  const state: { value: Record<string, unknown>; valid?: boolean; problems: string[] } = {
    value: initial,
    problems: [],
  };
  function Harness(): React.ReactElement {
    const [value, setValue] = React.useState(initial);
    state.value = value;
    return (
      <DynamicForm
        schema={schema}
        value={value}
        onValueChange={setValue}
        onDefaultsFilled={() => {}}
        onValidChange={(valid) => (state.valid = valid)}
        onProblemsChange={(problems) => (state.problems = problems.map((problem) => problem.path))}
      />
    );
  }
  return { view: render(<Harness />), state };
}

describe("a field edited as text", () => {
  it("does not leave the old value behind a text that is not JSON", async () => {
    const { view, state } = setup({ env: { A: "1" } });
    expect(state.valid).toBe(true);
    const editor = view.getByTestId("field-env");
    await type({ element: editor, text: '{ "A": "2", }' });
    expect(state).toMatchObject({ valid: false, problems: ["env"], value: { env: '{ "A": "2", }' } });
    expect(view.getByText(/not valid JSON/)).toBeTruthy();
    await type({ element: editor, text: '{ "A": "2" }' });
    expect(state).toMatchObject({ valid: true, problems: [], value: { env: { A: "2" } } });
  });

  it("says so inside a group too, and keeps the text when the field is drawn again", async () => {
    const { view, state } = setup({ nested: { labels: "{" } });
    expect(state.problems).toEqual(["nested.labels"]);
    expect((view.getByTestId("field-nested.labels") as HTMLTextAreaElement).value).toBe("{");
  });

  it("holds JSON of the wrong shape, for the server to refuse", async () => {
    await loadAjv();
    const { view, state } = setup({ env: {} });
    await type({ element: view.getByTestId("field-env"), text: '{ "A": 5 }' });
    expect(state.value.env).toEqual({ A: 5 });
    expect(view.container.querySelector(".text-destructive")).not.toBeNull();
  });

  it("blocks the form while a structured field cannot be read", async () => {
    const { view, state } = setup({ steps: [{ a: 1 }] });
    const text = view.container.querySelector("textarea#field-steps") as HTMLTextAreaElement;
    await type({ element: text, text: "[{" });
    expect(state).toMatchObject({ valid: false, problems: ["steps"], value: { steps: [{ a: 1 }] } });
    await type({ element: text, text: "[]" });
    expect(state).toMatchObject({ valid: true, value: { steps: [] } });
  });
});
