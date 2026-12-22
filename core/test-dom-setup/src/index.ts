/// <reference lib="dom" />
/**
 * Test Setup for Frontend Packages
 *
 * This file sets up the DOM environment and Testing Library for Bun tests.
 * Preload this single file in bunfig.toml.
 *
 * Plugin packages preload `@checkstack/test-utils-frontend/setup`, which
 * re-exports this module. The UI foundation packages (`@checkstack/ui`,
 * `@checkstack/frontend-api`) that `@checkstack/test-utils-frontend` itself
 * builds on import it from here, so there is no dependency cycle.
 *
 * Usage in bunfig.toml:
 * [test]
 * preload = ["@checkstack/test-dom-setup"]
 */

// Register Happy DOM globals first (document, window, etc.). Idempotent: a
// test FILE may import this setup directly (so it also runs under the ROOT
// test runner, whose bunfig does not preload it), while the package-level
// bunfig preload has already registered the DOM in package-scoped runs -
// registering twice throws, so guard on an existing document.
import { GlobalRegistrator } from "@happy-dom/global-registrator";
if (!("document" in globalThis)) {
  GlobalRegistrator.register();
}

// A failed assertion prints what it received. For an element that means its
// React fiber and the whole document behind it: hundreds of megabytes and
// seconds per attempt, which `waitFor` then repeats until the test times out.
// Print the markup instead.
const PRINTED_MARKUP = 1000;
Object.defineProperty(Node.prototype, Symbol.for("nodejs.util.inspect.custom"), {
  configurable: true,
  value(this: Node): string {
    const markup =
      "outerHTML" in this ? String(this.outerHTML) : `${this.nodeName} ${this.textContent ?? ""}`;
    return markup.length > PRINTED_MARKUP ? `${markup.slice(0, PRINTED_MARKUP)}...` : markup;
  },
});

// Then set up Testing Library
import { afterEach, expect } from "bun:test";
import { cleanup } from "@testing-library/react";
import * as matchers from "@testing-library/jest-dom/matchers";

// Extend expect with Testing Library matchers (toBeInTheDocument, etc.)
expect.extend(matchers);

// Clean up render after each test to prevent memory leaks
afterEach(() => {
  cleanup();
});
