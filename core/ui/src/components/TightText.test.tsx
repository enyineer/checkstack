import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { TightText } from "./TightText";
import { THIN_SPACE } from "../formatting/spacing";

describe("TightText", () => {
  it("joins the parts with a thin space set in the proportional font", () => {
    const html = renderToStaticMarkup(<TightText text={"04:21 PM"} />);
    expect(html).toBe(
      `<span>04:21<span class="font-sans">${THIN_SPACE}</span>PM</span>`,
    );
  });

  it("renders a single part without a gap", () => {
    expect(renderToStaticMarkup(<TightText text="now" />)).toBe(
      "<span>now</span>",
    );
  });
});
