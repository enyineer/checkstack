import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { DynamicForm } from "./DynamicForm";
import { VisibilityToggle } from "./SecretFields";

afterEach(() => cleanup());

const secretSchema = {
  type: "object",
  properties: {
    password: {
      type: "string",
      "x-secret": true,
      description: "The password your provider gave you.",
    },
  },
};

describe("secret field show/hide toggle", () => {
  it("is centered on the input's vertical midpoint, never a fixed top offset", () => {
    const view = render(<VisibilityToggle visible={false} onToggle={() => {}} />);
    const className = view.getByRole("button").className;
    expect(className).toContain("top-1/2");
    expect(className).toContain("-translate-y-1/2");
    // A fixed offset (top-2.5 with a 20px icon) sat 5px low in a 32px input.
    expect(className).not.toMatch(/\btop-(?:2|2\.5|3)\b/);
  });

  it("uses a 16px icon like every other in-input adornment", () => {
    const view = render(<VisibilityToggle visible onToggle={() => {}} />);
    expect(view.getByRole("button").querySelector("svg")?.getAttribute("class")).toContain("h-4 w-4");
  });

  it("pins to the first line of a multiline secret instead", () => {
    const view = render(<VisibilityToggle visible={false} onToggle={() => {}} multiline />);
    expect(view.getByRole("button").className).toContain("top-1");
  });
});

describe("stored secret placeholder", () => {
  it("does not repeat the helper line that explains the stored value", () => {
    const view = render(
      <DynamicForm
        onDefaultsFilled={() => {}}
        schema={secretSchema}
        value={{ password: "" }}
        onValueChange={() => {}}
        keepExistingSecretFields={["password"]}
      />,
    );
    const input = view.container.querySelector("input") as HTMLInputElement;
    expect(input.placeholder).toBe("••••••••");
    expect(input.placeholder.toLowerCase()).not.toContain("stored");
  });
});
