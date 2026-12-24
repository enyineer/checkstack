import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { renderToStaticMarkup } from "react-dom/server";
import { Toggle } from "./Toggle";

const noop = () => {};

afterEach(cleanup);

// Regression (final UX critique M12): switches were announced as just
// "switch". A Toggle without aria-label, aria-labelledby or id (for a
// <label htmlFor>) no longer compiles.
describe("Toggle accessible name", () => {
  it("renders the name it is given", () => {
    const html = renderToStaticMarkup(<Toggle ariaLabel="Run on Shop" checked onCheckedChange={noop} />);
    expect(html).toContain('role="switch"');
    expect(html).toContain('aria-label="Run on Shop"');
    const labeled = renderToStaticMarkup(<Toggle ariaLabelledBy="hint" checked={false} onCheckedChange={noop} />);
    expect(labeled).toContain('aria-labelledby="hint"');
  });

  it("refuses a nameless switch at compile time", () => {
    // @ts-expect-error a switch needs aria-label, aria-labelledby or id
    const nameless = <Toggle checked onCheckedChange={noop} />;
    expect(nameless).toBeDefined();
    const byId = <Toggle id="opt" checked onCheckedChange={noop} />;
    expect(byId).toBeDefined();
  });
});

describe("Toggle color", () => {
  it("means the same in both themes: on is cobalt, never green or theme-dependent", () => {
    const { getByRole, rerender } = render(<Toggle checked onCheckedChange={() => {}} ariaLabel="Email" />);
    expect(getByRole("switch").className).toContain("bg-link");
    expect(getByRole("switch").className).not.toMatch(/dark:|success|status-up/);
    rerender(<Toggle checked={false} onCheckedChange={() => {}} ariaLabel="Email" />);
    expect(getByRole("switch").className).toContain("bg-input");
  });

  it("does not look off when it only cannot be moved", () => {
    const { getByRole, rerender } = render(
      <Toggle checked={false} disabled onCheckedChange={() => {}} ariaLabel="Email" />,
    );
    // An outline without a fill, not the gray track of "off".
    expect(getByRole("switch").className).toContain("disabled:border-border-strong");
    expect(getByRole("switch").className).toContain("disabled:bg-surface-inset");
    const thumb = () => getByRole("switch").firstElementChild!.className;
    const off = thumb();
    rerender(<Toggle checked disabled onCheckedChange={() => {}} ariaLabel="Email" />);
    expect(thumb()).not.toBe(off);
  });
});
