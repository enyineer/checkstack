import "@checkstack/test-dom-setup";
import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { cleanup, renderHook } from "@testing-library/react";
import {
  composeDocumentTitle,
  setDocumentStatusPrefix,
  usePageTitle,
} from "./documentTitle";

beforeEach(() => {
  document.title = "Checkstack";
});
afterEach(() => {
  cleanup();
  setDocumentStatusPrefix({ prefix: undefined });
});

describe("composeDocumentTitle", () => {
  it("names the page before the app", () => {
    expect(composeDocumentTitle({ pageTitle: "Secrets", statusPrefix: undefined })).toBe(
      "Secrets · Checkstack",
    );
  });

  it("falls back to the app name and puts the status first", () => {
    expect(composeDocumentTitle({ pageTitle: undefined, statusPrefix: undefined })).toBe("Checkstack");
    expect(composeDocumentTitle({ pageTitle: "Secrets", statusPrefix: "Systems down · " })).toBe(
      "Systems down · Secrets · Checkstack",
    );
  });
});

describe("usePageTitle", () => {
  it("sets the tab title and releases it on unmount", () => {
    const { unmount } = renderHook(() => usePageTitle("Secrets"));
    expect(document.title).toBe("Secrets · Checkstack");
    unmount();
    expect(document.title).toBe("Checkstack");
  });

  it("changes with the page and keeps the status prefix across pages", () => {
    setDocumentStatusPrefix({ prefix: "Systems down · " });
    const { rerender } = renderHook(({ title }) => usePageTitle(title), {
      initialProps: { title: "Secrets" },
    });
    expect(document.title).toBe("Systems down · Secrets · Checkstack");
    rerender({ title: "Teams" });
    expect(document.title).toBe("Systems down · Teams · Checkstack");
    setDocumentStatusPrefix({ prefix: undefined });
    expect(document.title).toBe("Teams · Checkstack");
  });

  it("lets the newest page win and restores the previous one", () => {
    const first = renderHook(() => usePageTitle("Systems"));
    const second = renderHook(() => usePageTitle("Checkout API"));
    expect(document.title).toBe("Checkout API · Checkstack");
    second.unmount();
    expect(document.title).toBe("Systems · Checkstack");
    first.unmount();
    expect(document.title).toBe("Checkstack");
  });
});
