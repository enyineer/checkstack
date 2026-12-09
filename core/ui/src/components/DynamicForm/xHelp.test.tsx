import "@checkstack/test-utils-frontend/setup";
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
