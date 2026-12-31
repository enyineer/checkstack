import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { DynamicOptionsField } from "./DynamicOptionsField";
import { PickOrTemplateField } from "./PickOrTemplateField";
import type { OptionsResolver } from "./types";

afterEach(cleanup);

/** Fails once, then answers. */
function failsOnce(): Record<string, OptionsResolver> {
  let calls = 0;
  return {
    systems: async () => {
      calls += 1;
      if (calls === 1) throw new TypeError("Failed to fetch");
      return [{ value: "s1", label: "checkout-api" }];
    },
  };
}

const field = {
  id: "system",
  label: "System",
  value: undefined,
  resolverName: "systems",
  searchable: true,
  formValues: {},
  onChange: () => {},
};

describe("options that could not be loaded", () => {
  it("are said in the shared words, and Try again loads them", async () => {
    const view = render(<DynamicOptionsField {...field} optionsResolvers={failsOnce()} />);
    expect(await view.findByText(/^Could not load the options\./)).toBeTruthy();
    expect(view.container.textContent).not.toContain("Failed to fetch");
    fireEvent.click(view.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(view.getByRole("combobox")).toBeTruthy());
    expect(view.queryByText(/Could not load/)).toBeNull();
  });

  it("leave a template field usable, and Try again brings the list back", async () => {
    const view = render(
      <PickOrTemplateField
        {...field}
        row={{ label: "System" }}
        optionsResolvers={failsOnce()}
        templateCompletionProvider={() => ({ replaceStart: 0, replaceEnd: 0, items: [] })}
      />,
    );
    expect(await view.findByText(/Could not load the list\..*Enter an id or a template\./)).toBeTruthy();
    fireEvent.click(view.getAllByRole("button", { name: "Try again" }).at(-1)!);
    expect(await view.findByRole("button", { name: "Use a template" })).toBeTruthy();
    expect(view.queryByText(/Could not load/)).toBeNull();
  });
});
