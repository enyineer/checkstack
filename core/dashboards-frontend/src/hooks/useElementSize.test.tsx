import "@checkstack/test-utils-frontend/setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import React from "react";
import { cleanup, render } from "@checkstack/test-utils-frontend";
import { useElementSize } from "./useElementSize";

/** The DOM of the tests lays nothing out, so every element says its own size. */
const SIZE = { clientWidth: 316, clientHeight: 200 };
const saved = Object.keys(SIZE).map(
  (key) => [key, Object.getOwnPropertyDescriptor(HTMLElement.prototype, key)] as const,
);

beforeEach(() => {
  for (const [key, value] of Object.entries(SIZE)) {
    Object.defineProperty(HTMLElement.prototype, key, { configurable: true, value });
  }
});
afterEach(() => {
  cleanup();
  for (const [key, descriptor] of saved) {
    if (descriptor) Object.defineProperty(HTMLElement.prototype, key, descriptor);
    else Reflect.deleteProperty(HTMLElement.prototype, key);
  }
});

const Probe: React.FC<{ mounted?: boolean }> = ({ mounted = true }) => {
  const { ref, width, height } = useElementSize<HTMLDivElement>();
  return mounted ? (
    <div
      ref={ref}
      style={{ paddingLeft: "8px", paddingRight: "8px" }}
      data-testid="box"
    >
      {width}x{height}
    </div>
  ) : null;
};

describe("useElementSize", () => {
  it("knows the content box before the first paint, without a resize", () => {
    const { getByTestId } = render(<Probe />);
    // No timer and no frame has run since the render.
    expect(getByTestId("box").textContent).toBe("300x200");
  });

  it("measures an element that mounts after the hook", () => {
    const view = render(<Probe mounted={false} />);
    view.rerender(<Probe />);
    expect(view.getByTestId("box").textContent).toBe("300x200");
  });
});
