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

  it("shows Learn more only for fields that declare help", () => {
    const { queryByRole } = render(
      <DynamicForm onDefaultsFilled={() => {}} schema={schema} value={{}} onValueChange={() => {}} />,
    );
    expect(queryByRole("button", { name: "Learn more: Channel" })).toBeTruthy();
    expect(queryByRole("button", { name: "Learn more: Plain" })).toBeNull();
  });

  it("opens the help popover with the schema's text", () => {
    const { getByRole, getByText } = render(
      <DynamicForm onDefaultsFilled={() => {}} schema={schema} value={{}} onValueChange={() => {}} />,
    );
    fireEvent.click(getByRole("button", { name: "Learn more: Channel" }));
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
    "renders Learn more for %s",
    async (label) => {
      const { findByRole } = render(
        <DynamicForm
          onDefaultsFilled={() => {}}
          schema={schema}
          value={{}}
          onValueChange={() => {}}
          optionsResolvers={optionsResolvers}
        />,
      );
      expect(await findByRole("button", { name: `Learn more: ${label}` })).toBeTruthy();
    },
  );

  it("renders Learn more for a picker that also takes a template", async () => {
    const { findByRole } = render(
      <DynamicForm
        onDefaultsFilled={() => {}}
        schema={schema}
        value={{}}
        onValueChange={() => {}}
        optionsResolvers={optionsResolvers}
        templateCompletionProvider={() => null}
      />,
    );
    expect(await findByRole("button", { name: "Learn more: System" })).toBeTruthy();
  });

  // The "none" editor mode renders no code editor, which cannot load under
  // the DOM test setup; the label row is the same for every mode.
  it("renders Learn more for a multi-type editor field", () => {
    const { queryByRole } = render(
      <DynamicForm
        onDefaultsFilled={() => {}}
        schema={{
          type: "object",
          properties: {
            body: { type: "string", "x-editor-types": ["none"], "x-help": help },
          },
        }}
        value={{}}
        onValueChange={() => {}}
      />,
    );
    expect(queryByRole("button", { name: "Learn more: Body" })).toBeTruthy();
  });
});
