import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, render, renderHook } from "@testing-library/react";
import { AppMark } from "./AppMark";
import { appMarkDataUri, appMarkShowsStatus, appMarkSvg } from "./AppMark.logic";
import {
  setDocumentIcon,
  useDocumentStatusIcon,
  withTitlePrefix,
} from "../hooks/useDocumentStatusIcon";
import { porcelainTokens } from "../tokens/porcelain";

afterEach(() => {
  cleanup();
  for (const link of document.querySelectorAll('link[rel~="icon"]')) link.remove();
});

describe("AppMark", () => {
  it("renders the plain ink mark", () => {
    const { container } = render(<AppMark title="Checkstack" />);
    const svg = container.querySelector("svg");
    expect(svg?.getAttribute("aria-label")).toBe("Checkstack");
    expect(svg?.querySelector("polyline")).not.toBeNull();
    expect(svg?.getAttribute("data-status")).toBeNull();
  });

  it("carries a status glyph only for degraded, down and maintenance", () => {
    for (const status of ["degraded", "down", "maintenance"] as const) {
      const { container } = render(<AppMark status={status} />);
      expect(container.querySelector("svg")?.getAttribute("data-status")).toBe(status);
      cleanup();
    }
    for (const status of ["up", "nodata", "paused"] as const) {
      expect(appMarkShowsStatus(status)).toBe(false);
    }
  });
});

describe("appMarkSvg", () => {
  it("uses literal token hexes (favicons cannot read CSS vars)", () => {
    const svg = appMarkSvg();
    expect(svg).toContain(porcelainTokens.light.ink);
    expect(svg).not.toContain("var(");
    expect(svg).not.toContain("gradient");
  });

  it("adds the down diamond in the corner when down", () => {
    const svg = appMarkSvg({ status: "down" });
    expect(svg).toContain("<polygon");
    expect(svg).toContain(porcelainTokens.light.down);
  });

  it("encodes a data URI", () => {
    expect(appMarkDataUri({ status: "up" })).toStartWith("data:image/svg+xml,");
  });
});

describe("useDocumentStatusIcon", () => {
  it("swaps the favicon and restores it on unmount", () => {
    setDocumentIcon({ doc: document, href: "/favicon.svg" });
    const { unmount, rerender } = renderHook(
      ({ status }: { status: "up" | "down" | undefined }) =>
        useDocumentStatusIcon({ status }),
      { initialProps: { status: "down" } },
    );
    const link = () =>
      document.querySelector<HTMLLinkElement>('link[rel~="icon"]')?.getAttribute("href");
    expect(link()).toBe(appMarkDataUri({ status: "down" }));
    rerender({ status: "up" });
    expect(link()).toBe(appMarkDataUri({ status: "up" }));
    unmount();
    expect(link()).toBe("/favicon.svg");
  });

  it("prefixes and restores the document title", () => {
    document.title = "Checkstack";
    const { unmount } = renderHook(() =>
      useDocumentStatusIcon({ status: "down", titlePrefix: "(1 down) " }),
    );
    expect(document.title).toBe("(1 down) Checkstack");
    unmount();
    expect(document.title).toBe("Checkstack");
  });

  it("never stacks prefixes", () => {
    expect(
      withTitlePrefix({ title: "(1 down) X", prefix: "(2 down) ", previousPrefix: "(1 down) " }),
    ).toBe("(2 down) X");
  });

  it("creates the icon link when the document has none", () => {
    const previous = setDocumentIcon({ doc: document, href: "data:x" });
    expect(previous).toBe("");
    expect(document.querySelector('link[rel~="icon"]')?.getAttribute("href")).toBe("data:x");
  });
});
