import "@checkstack/test-dom-setup";
import { describe, expect, it } from "bun:test";
import { fireEvent, render } from "@testing-library/react";
import { DynamicForm } from "./DynamicForm";

describe("DynamicForm x-help", () => {
  const schema = {
    type: "object",
    properties: {
      channel: {
        type: "string",
        description: "Where to post.",
        "x-help": {
          summary: "The Slack channel the message goes to.",
          example: "#ops",
        },
      },
      plain: { type: "string" },
    },
  };

  it("shows an 'i' button only for fields that declare help", () => {
    const { queryByRole } = render(
      <DynamicForm schema={schema} value={{}} onChange={() => {}} />,
    );
    expect(queryByRole("button", { name: "Help: Channel" })).toBeTruthy();
    expect(queryByRole("button", { name: "Help: Plain" })).toBeNull();
  });

  it("opens the help popover with the schema's text", () => {
    const { getByRole, getByText } = render(
      <DynamicForm schema={schema} value={{}} onChange={() => {}} />,
    );
    fireEvent.click(getByRole("button", { name: "Help: Channel" }));
    expect(getByText("The Slack channel the message goes to.")).toBeTruthy();
    expect(getByText("#ops")).toBeTruthy();
  });
});

describe("DynamicForm x-help on every field kind", () => {
  const help = { summary: "Explains the field." };
  const schema = {
    type: "object",
    properties: {
      enabled: { type: "boolean", "x-help": help },
      token: { type: "string", "x-secret": true, "x-help": help },
      tags: { type: "array", items: { type: "string" }, "x-help": help },
      system: {
        type: "string",
        "x-options-resolver": "systems",
        "x-help": help,
      },
    },
  };
  const optionsResolvers = {
    systems: async () => [{ value: "sys-1", label: "Checkout" }],
  };

  it.each(["Enabled", "Token", "Tags", "System"])(
    "renders the help button for %s",
    async (label) => {
      const { findByRole } = render(
        <DynamicForm
          schema={schema}
          value={{}}
          onChange={() => {}}
          optionsResolvers={optionsResolvers}
        />,
      );
      expect(await findByRole("button", { name: `Help: ${label}` })).toBeTruthy();
    },
  );

  it("renders the help button for a picker that also takes a template", async () => {
    const { findByRole } = render(
      <DynamicForm
        schema={schema}
        value={{}}
        onChange={() => {}}
        optionsResolvers={optionsResolvers}
        templateCompletionProvider={() => null}
      />,
    );
    expect(await findByRole("button", { name: "Help: System" })).toBeTruthy();
  });

  // The "none" editor mode renders no code editor, which cannot load under
  // the DOM test setup; the label row is the same for every mode.
  it("renders the help button for a multi-type editor field", () => {
    const { queryByRole } = render(
      <DynamicForm
        schema={{
          type: "object",
          properties: {
            body: { type: "string", "x-editor-types": ["none"], "x-help": help },
          },
        }}
        value={{}}
        onChange={() => {}}
      />,
    );
    expect(queryByRole("button", { name: "Help: Body" })).toBeTruthy();
  });
});
