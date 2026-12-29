import { describe, expect, it } from "bun:test";
import { renderTemplatePreview } from "../index";

describe("urlencode", () => {
  it("encodes a value for a URL or a form body", () => {
    const render = (x: unknown) => renderTemplatePreview({ value: "{{ x | urlencode }}", context: { x } });
    expect(render("a&b=c d")).toBe("a%26b%3Dc%20d");
    expect(render(5)).toBe("5");
    expect(render({ a: 1 })).toBe("%7B%22a%22%3A1%7D");
    expect(render(undefined)).toBe("");
  });
});
