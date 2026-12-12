import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { Input } from "./Input";

afterEach(() => cleanup());

function classesOf(element: Element): string[] {
  return element.className.split(/\s+/);
}

describe("Input appearance", () => {
  it("bare drops the border, background and the whole focus ring, offset included", () => {
    const { getByRole } = render(<Input appearance="bare" aria-label="q" />);
    const classes = classesOf(getByRole("textbox"));
    expect(classes).toContain("border-0");
    expect(classes).toContain("bg-transparent");
    expect(classes.some((c) => c.includes("ring-offset"))).toBe(false);
    expect(classes.some((c) => c.startsWith("focus-visible:ring"))).toBe(false);
  });

  it("field keeps the bordered control with its focus ring", () => {
    const { getByRole } = render(<Input aria-label="q" />);
    const classes = classesOf(getByRole("textbox"));
    expect(classes).toContain("border-input");
    expect(classes).toContain("focus-visible:ring-2");
  });
});
