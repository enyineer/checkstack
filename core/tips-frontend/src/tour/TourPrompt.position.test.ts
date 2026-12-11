import { describe, expect, it } from "bun:test";
import { TOUR_PROMPT_POSITION } from "./TourPrompt";

// Regression (final UX critique M19): on a phone the "New for you" prompt sat
// exactly over the health-check editor's sticky Test / Discard / Save bar.
describe("tour prompt position", () => {
  it("keeps clear of the bottom on small screens and docks bottom-right from sm up", () => {
    const classes = TOUR_PROMPT_POSITION.split(" ");
    const mobile = classes.filter((cls) => !cls.includes(":"));
    expect(mobile.some((cls) => cls.startsWith("bottom-"))).toBe(false);
    expect(mobile).toContain("top-16");
    expect(classes).toContain("sm:bottom-4");
    expect(classes).toContain("sm:right-4");
  });
});
