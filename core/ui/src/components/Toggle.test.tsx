import { describe, expect, it } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Toggle } from "./Toggle";

const noop = () => {};

// Regression (final UX critique M12): switches were announced as just
// "switch". A Toggle without aria-label, aria-labelledby or id (for a
// <label htmlFor>) no longer compiles.
describe("Toggle accessible name", () => {
  it("renders the name it is given", () => {
    const html = renderToStaticMarkup(<Toggle aria-label="Run on Shop" checked onCheckedChange={noop} />);
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-label="Run on Shop"');
    const labelled = renderToStaticMarkup(<Toggle aria-labelledby="hint" checked={false} onCheckedChange={noop} />);
    expect(labelled).toContain('aria-labelledby="hint"');
  });

  it("refuses a nameless switch at compile time", () => {
    // @ts-expect-error a switch needs aria-label, aria-labelledby or id
    const nameless = <Toggle checked onCheckedChange={noop} />;
    expect(nameless).toBeDefined();
    const byId = <Toggle id="opt" checked onCheckedChange={noop} />;
    expect(byId).toBeDefined();
  });
});
