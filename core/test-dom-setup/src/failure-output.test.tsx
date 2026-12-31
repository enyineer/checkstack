import "./index";
import { describe, expect, it } from "bun:test";
import { render } from "@testing-library/react";

const messageOf = (assertion: () => void): string => {
  try {
    assertion();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  throw new Error("the assertion passed");
};

describe("a failed assertion on an element", () => {
  const view = () => render(<ul>{Array.from({ length: 50 }, (_, i) => <li key={i}>row {i}</li>)}</ul>);

  it("prints the start of its HTML, not the DOM implementation", () => {
    const list = view().getByRole("list");
    for (const assertion of [() => expect(list).toBeNull(), () => expect(list).toBe(document.body)]) {
      const message = messageOf(assertion);
      expect(message).toContain("<ul><li>row 0</li>");
      expect(message.length).toBeLessThan(2000);
    }
  });

  it("prints short markup in full", () => {
    const { getByText } = render(<b>hello</b>);
    expect(messageOf(() => expect(getByText("hello")).toBeNull())).toContain("<b>hello</b>");
    expect(messageOf(() => expect(getByText("hello").firstChild).toBeNull())).toContain("#text hello");
  });
});
