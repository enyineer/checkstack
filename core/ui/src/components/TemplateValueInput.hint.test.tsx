import "@checkstack/test-utils-frontend/setup";
import { describe, expect, it, mock } from "bun:test";
import { fireEvent, render, within } from "@testing-library/react";
import {
  CaptionWithDelimiters,
  EXPRESSION_HINT,
  TemplateValueInput,
  stripTemplateDelimiters,
} from "./TemplateValueInput";

describe("stripTemplateDelimiters", () => {
  it("removes the braces and the spaces just inside them", () => {
    expect(stripTemplateDelimiters("{{ trigger.payload.x }} == 1")).toBe(
      "trigger.payload.x == 1",
    );
    expect(stripTemplateDelimiters("{{a}} and {{ b }}")).toBe("a and b");
  });
  it("leaves clean expressions alone", () => {
    expect(stripTemplateDelimiters("a == 1")).toBe("a == 1");
  });
});

describe("CaptionWithDelimiters", () => {
  it("keeps the {{ }} pair together in a nowrap code element", () => {
    const { container } = render(<p><CaptionWithDelimiters text={EXPRESSION_HINT} /></p>);
    const code = within(container).getByText("{{ }}");
    expect(code.tagName).toBe("CODE");
    expect(code.className).toContain("whitespace-nowrap");
    expect(container.textContent).toBe(EXPRESSION_HINT);
  });
});

describe("expression delimiter error", () => {
  it("offers a one-click fix", () => {
    const onChange = mock((_value: string) => {});
    const { getByRole } = render(
      <TemplateValueInput
        mode="expression"
        value="{{ trigger.payload.x }} == 1"
        onChange={onChange}
      />,
    );
    fireEvent.click(getByRole("button", { name: "Remove them for me" }));
    expect(onChange).toHaveBeenCalledWith("trigger.payload.x == 1");
  });
});
