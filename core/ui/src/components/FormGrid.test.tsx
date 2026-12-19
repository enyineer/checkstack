import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { FormGrid, FormGridAction, FormRow } from "./FormRow";
import { Input } from "./Input";

afterEach(cleanup);

describe("FormGrid", () => {
  it("is a grid that collapses to one column below sm", () => {
    const { container } = render(
      <FormGrid>
        <FormRow label="A">
          <Input />
        </FormRow>
      </FormGrid>,
    );
    const grid = container.querySelector("[data-form-grid]") as HTMLElement;
    expect(grid.className).toContain("grid-cols-1");
    expect(grid.className).toContain("sm:grid-cols-2");
  });

  it("supports one to four columns", () => {
    const { container, rerender } = render(<FormGrid columns={3}>{null}</FormGrid>);
    expect((container.firstElementChild as HTMLElement).className).toContain("lg:grid-cols-3");
    rerender(<FormGrid columns={1}>{null}</FormGrid>);
    expect((container.firstElementChild as HTMLElement).className).not.toContain("sm:grid-cols");
  });

  it("lays its rows out on shared subgrid tracks (label, hint, control, help)", () => {
    const { container } = render(
      <FormGrid>
        <FormRow label="A" hint="hint" help="help">
          <Input />
        </FormRow>
        <FormRow label="B">
          <Input />
        </FormRow>
      </FormGrid>,
    );
    const rows = container.querySelectorAll("[data-form-row]");
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.className).toContain("grid-rows-subgrid");
      expect(row.className).toContain("row-span-4");
      // Four cells in a fixed order: label line, hint, control, help / error.
      expect(row.children).toHaveLength(4);
      expect(row.children[2]?.hasAttribute("data-form-control")).toBe(true);
    }
  });

  it("outside a grid a row does not use subgrid", () => {
    const { container } = render(
      <FormRow label="A">
        <Input />
      </FormRow>,
    );
    const row = container.querySelector("[data-form-row]") as HTMLElement;
    expect(row.className).not.toContain("subgrid");
    expect(row.className).not.toContain("row-span-4");
  });

  it("keeps the label line a fixed height, with or without an icon", () => {
    const { container } = render(
      <FormGrid>
        <FormRow label="With icon" icon={<svg data-testid="icon" />}>
          <Input />
        </FormRow>
        <FormRow label="Plain">
          <Input />
        </FormRow>
      </FormGrid>,
    );
    const lines = [...container.querySelectorAll("[data-form-row]")].map(
      (row) => row.children[0] as HTMLElement,
    );
    expect(lines).toHaveLength(2);
    for (const line of lines) expect(line.className).toContain("h-5");
    expect(container.querySelector('[data-testid="icon"]')?.parentElement?.getAttribute("aria-hidden")).toBe("true");
  });

  it("renders help and error under the control and wires the error id", () => {
    const { getByText, container } = render(
      <FormGrid>
        <FormRow label="A" help="Format: x" error="Required." errorId="a-error">
          <Input aria-describedby="a-error" />
        </FormRow>
      </FormGrid>,
    );
    expect(getByText("Format: x")).toBeTruthy();
    const error = getByText("Required.");
    expect(error.id).toBe("a-error");
    const row = container.querySelector("[data-form-row]") as HTMLElement;
    expect(row.children[3]?.contains(error)).toBe(true);
  });

  it("an action takes the control track of the row group", () => {
    const { container } = render(
      <FormGrid>
        <FormRow label="A">
          <Input />
        </FormRow>
        <FormGridAction>
          <button type="button">Go</button>
        </FormGridAction>
      </FormGrid>,
    );
    const action = container.querySelector("button")?.parentElement as HTMLElement;
    expect(action.className).toContain("row-start-3");
    expect(action.parentElement?.className).toContain("grid-rows-subgrid");
  });
});
