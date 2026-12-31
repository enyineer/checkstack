import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { DynamicForm } from "./DynamicForm";
import type { JsonSchema } from "./types";

afterEach(() => cleanup());

const schema: JsonSchema = {
  type: "object",
  properties: {
    password: { type: "string", title: "Password", "x-secret": true },
  },
};

const noop = () => {};

/**
 * 09-10: a never-configured provider showed "A value is stored". The form only
 * claims a stored secret when the caller says so (`keepExistingSecretFields`)
 * or the value is a stored-secret marker, so a caller must NOT pass a secret
 * key it has no stored value for.
 */
describe("stored secret hint", () => {
  it("is absent on a fresh form", () => {
    const view = render(<DynamicForm onDefaultsFilled={() => {}} schema={schema} value={{}} onValueChange={noop} />);
    expect(view.queryByText(/value is stored/i)).toBeNull();
    expect(view.container.querySelector("input")?.getAttribute("placeholder") ?? "").not.toContain("•");
  });

  it("is shown only when the caller lists the key", () => {
    const view = render(
      <DynamicForm onDefaultsFilled={() => {}} schema={schema} value={{}} onValueChange={noop} keepExistingSecretFields={["password"]} />,
    );
    expect(view.getByText(/value is stored/i)).toBeTruthy();
  });
});
