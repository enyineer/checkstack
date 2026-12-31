import "@checkstack/test-dom-setup";
import React from "react";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { act, cleanup, fireEvent, render } from "@testing-library/react";

import { useEditorForm } from "../../hooks/useEditorForm";
import { DynamicForm } from "./DynamicForm";
import type { JsonSchema } from "./types";
import type { FieldProblem } from "./schemaValidation.logic";

afterEach(cleanup);

const schema: JsonSchema = {
  type: "object",
  required: ["url", "kind", "auth"],
  properties: {
    kind: { type: "string", const: "http" },
    url: { type: "string", title: "URL" },
    timeout: { type: "number", default: 30, title: "Timeout" },
    tags: { type: "array", items: { type: "string" }, title: "Tags" },
    auth: {
      type: "object",
      title: "Sign-in",
      required: ["user"],
      properties: { user: { type: "string", title: "User name" }, note: { type: "string" } },
    },
  },
};

const noop = () => {};

describe("DynamicForm: errors after a save attempt (BC-42)", () => {
  it("shows nothing while the person has not tried to save", () => {
    const view = render(
      <DynamicForm schema={schema} value={{}} onValueChange={noop} onDefaultsFilled={noop} />,
    );
    expect(view.queryByText("Enter a URL.")).toBeNull();
    expect(view.container.querySelectorAll('[aria-invalid="true"]').length).toBe(0);
  });

  it("shows one message per empty required field with revealAllErrors, untouched or nested", () => {
    const view = render(
      <DynamicForm
        schema={schema}
        value={{}}
        onValueChange={noop}
        onDefaultsFilled={noop}
        revealAllErrors
      />,
    );
    expect(view.getAllByText("Enter a URL.").length).toBe(1);
    expect(view.getAllByText("Enter a user name.").length).toBe(1);
    expect(view.container.querySelectorAll('[aria-invalid="true"]').length).toBe(2);
    // The message is tied to its control.
    const url = view.getByLabelText(/^URL/);
    const describedBy = url.getAttribute("aria-describedby") ?? "";
    expect(view.container.ownerDocument.querySelector(`#${CSS.escape(describedBy)}`)?.textContent).toContain("Enter a URL.");
  });

  it("reports its problems in form order, with the DOM id to jump to", () => {
    const reported: FieldProblem[][] = [];
    render(
      <DynamicForm
        schema={schema}
        value={{}}
        idPrefix="x"
        onValueChange={noop}
        onDefaultsFilled={noop}
        onProblemsChange={(problems) => reported.push([...problems])}
      />,
    );
    expect(reported.at(-1)?.map(({ path, message, fieldId }) => ({ path, message, fieldId }))).toEqual([
      { path: "url", message: "Enter a URL.", fieldId: "x-url" },
      { path: "auth.user", message: "Enter a user name.", fieldId: "x-auth.user" },
    ]);
  });
});

/** Type into a controlled input (Bun + React quirk, see storedSecretMarker.test.tsx). */
function typeInto(input: HTMLElement, value: string): void {
  act(() => {
    input.focus();
    fireEvent.focusIn(input);
  });
  fireEvent.change(input, { target: { value } });
  fireEvent.keyUp(input);
}

describe("DynamicForm: opening a record (BC-43)", () => {
  /** A record saved before the schema had `timeout`, `tags` and `kind`. */
  const record = { id: "1", config: { url: "https://a.example", auth: { user: "me" } } };

  const Editor: React.FC<{ onState: (state: { dirty: boolean; config: Record<string, unknown> }) => void }> = ({
    onState,
  }) => {
    const editor = useEditorForm<typeof record, { config: Record<string, unknown> }>({
      data: record,
      toForm: (data) => ({ config: data.config }),
      initial: { config: {} },
    });
    onState({ dirty: editor.dirty, config: editor.form.config });
    return (
      <DynamicForm
        schema={schema}
        value={editor.form.config}
        onValueChange={(config) => editor.patch({ config })}
        onDefaultsFilled={(fill) =>
          editor.fillDefaults((form) => ({ ...form, config: fill(form.config) }))
        }
      />
    );
  };

  it("never calls onChange by itself", () => {
    const onChange = mock(noop);
    render(
      <DynamicForm schema={schema} value={record.config} onValueChange={onChange} onDefaultsFilled={noop} />,
    );
    expect(onChange).toHaveBeenCalledTimes(0);
  });

  it("leaves the editor unchanged and still shows the defaults", () => {
    const states: Array<{ dirty: boolean; config: Record<string, unknown> }> = [];
    const view = render(<Editor onState={(state) => states.push(state)} />);
    expect(states.some((state) => state.dirty)).toBe(false);
    expect(states.at(-1)?.config.timeout).toBe(30);
    expect(states.at(-1)?.config.kind).toBe("http");
    expect((view.getByLabelText("Timeout") as HTMLInputElement).value).toBe("30");
  });

  it("counts a real edit as a change", () => {
    let last = { dirty: false, config: {} as Record<string, unknown> };
    const view = render(<Editor onState={(state) => (last = state)} />);
    typeInto(view.getByLabelText(/^URL/), "https://b.example");
    expect(last.dirty).toBe(true);
    expect(last.config).toEqual({
      url: "https://b.example",
      auth: { user: "me" },
      timeout: 30,
      tags: [],
      kind: "http",
    });
  });

  it("does not refill a default the person cleared", () => {
    let last = { dirty: false, config: {} as Record<string, unknown> };
    const view = render(<Editor onState={(state) => (last = state)} />);
    typeInto(view.getByLabelText("Timeout"), "");
    expect(last.config.timeout).toBeUndefined();
  });

  it("does not refill it either when the caller builds an equal schema on every render", () => {
    const build = (): JsonSchema => ({
      type: "object",
      properties: { size: { type: "number", title: "Size", default: 5 } },
    });
    let last: Record<string, unknown> = {};
    function Rebuilding() {
      const [value, setValue] = React.useState<Record<string, unknown>>({});
      last = value;
      return <DynamicForm schema={build()} value={value} onValueChange={setValue} onDefaultsFilled={setValue} />;
    }
    const view = render(<Rebuilding />);
    expect(last).toEqual({ size: 5 });
    typeInto(view.getByLabelText("Size"), "");
    expect(last.size).toBeUndefined();
  });

  it("renders nothing for a schema without fields (BC-52)", () => {
    const view = render(
      <DynamicForm schema={{ type: "object", properties: {} }} value={{}} onValueChange={noop} onDefaultsFilled={noop} />,
    );
    expect(view.container.textContent).toBe("");
  });
});
