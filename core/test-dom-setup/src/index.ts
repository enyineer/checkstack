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

// A failed `expect(element).toBeNull()` prints the element. Bun would follow it
// into the DOM implementation and React's internals: megabytes of text and up to
// minutes of work. Inside a `waitFor` that hit a test which only had to look
// twice, so it timed out on a busy machine and passed on a fast one.
const MAX_PRINTED = 500;
Object.defineProperty(Node.prototype, Symbol.for("nodejs.util.inspect.custom"), {
  configurable: true,
  value(this: Node): string {
    const html = this instanceof Element ? this.outerHTML : `${this.nodeName} ${this.textContent ?? ""}`;
    return html.length > MAX_PRINTED ? `${html.slice(0, MAX_PRINTED)}...` : html;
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
