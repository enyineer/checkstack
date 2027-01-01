import "@checkstack/test-dom-setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, render } from "@testing-library/react";
import { useIsMobile } from "./useIsMobile";

const original = globalThis.matchMedia;
afterEach(() => {
  cleanup();
  globalThis.matchMedia = original;
});

function setWidth({ mobile }: { mobile: boolean }) {
  const listeners = new Set<() => void>();
  const query = {
    matches: mobile,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  globalThis.matchMedia = (() => query) as unknown as typeof matchMedia;
  return {
    listeners,
    change: (matches: boolean) => {
      query.matches = matches;
      for (const listener of listeners) listener();
    },
  };
}

describe("useIsMobile", () => {
  const renders: boolean[] = [];
  const Probe = () => {
    renders.push(useIsMobile());
    return null;
  };

  it("is right in the very first render, so nothing is swapped after it", () => {
    setWidth({ mobile: true });
    renders.length = 0;
    render(<Probe />);
    expect(new Set(renders)).toEqual(new Set([true]));
  });

  it("follows the window and stops listening when it goes away", () => {
    const width = setWidth({ mobile: false });
    renders.length = 0;
    const { unmount } = render(<Probe />);
    act(() => width.change(true));
    expect(renders.at(-1)).toBe(true);
    unmount();
    expect(width.listeners.size).toBe(0);
  });
});
