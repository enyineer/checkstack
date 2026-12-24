import "@checkstack/test-dom-setup";
import { afterAll, afterEach, beforeAll, expect, it } from "bun:test";
import { cleanup, render } from "@testing-library/react";
import { useMeasuredWidth } from "./use-measured-width";

/** A 400 px box on a wall screen that is drawn 1.5 times as large. */
const realRect = Element.prototype.getBoundingClientRect;
const realWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "offsetWidth");

beforeAll(() => {
  Element.prototype.getBoundingClientRect = function () {
    return { ...realRect.call(this), width: 600, toJSON: () => ({}) };
  };
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get: () => 400,
  });
});
afterAll(() => {
  Element.prototype.getBoundingClientRect = realRect;
  if (realWidth) Object.defineProperty(HTMLElement.prototype, "offsetWidth", realWidth);
});
afterEach(() => cleanup());

function Probe() {
  const { ref, width } = useMeasuredWidth();
  return <div ref={ref}>width {width}</div>;
}

it("measures the layout width, not the zoomed one, so a chart is not cut off", () => {
  expect(render(<Probe />).container.textContent).toBe("width 400");
});
