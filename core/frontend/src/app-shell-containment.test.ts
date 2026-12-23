/**
 * Guard: the app shell's scrolling contract.
 *
 * - From `lg` up the shell is a fixed-height frame (`lg:h-dvh
 *   lg:overflow-hidden`): the DOCUMENT never scrolls and `<main>` scrolls
 *   itself (`lg:overflow-y-auto`, marked `data-shell-scroll`).
 * - Below `lg` the shell is `min-h-dvh`, `<main>` does NOT scroll (no
 *   unconditional `overflow-y-auto`) and the document does, with the top bar
 *   pinned by `position: sticky`.
 * - The fixed-height container and `<main>` are positioned (`relative`):
 *   absolutely positioned descendants (every `sr-only` label, popover
 *   anchors) use the nearest positioned ancestor as their containing block;
 *   with none they escaped the overflow containers, grew the DOCUMENT to
 *   several screens, and any `scrollIntoView` (the health check editor's
 *   section jumps) scrolled the window, pushing the header and banners off
 *   screen.
 */
import { describe, expect, it } from "bun:test";
import { readFileSync } from "node:fs";
import path from "node:path";

const read = (file: string): string =>
  readFileSync(path.join(import.meta.dir, file), "utf8");
const source = read("App.tsx");

function classNamesOf({ pattern }: { pattern: RegExp }): string[] {
  return [...source.matchAll(pattern)].map((match) => match[1] ?? "");
}
const tokens = (classes: string): string[] => classes.split(/\s+/);

describe("app shell scrolling contract", () => {
  const shells = classNamesOf({ pattern: /<div className="([^"]*)"/g }).filter(
    (classes) => tokens(classes).includes("min-h-dvh") && tokens(classes).includes("lg:h-dvh"),
  );

  it("has a document-scrolling shell below lg that freezes into a fixed frame at lg", () => {
    // The authenticated shell and the minimal (sign-in) shell.
    expect(shells.length).toBe(2);
    for (const classes of shells) {
      expect(tokens(classes)).toContain("lg:overflow-hidden");
      expect(tokens(classes)).toContain("relative");
      // Never a fixed height or clipping below lg: that would trap the document.
      expect(tokens(classes)).not.toContain("h-dvh");
      expect(tokens(classes)).not.toContain("overflow-hidden");
    }
  });

  it("scrolls <main> only from lg up, and positions it", () => {
    const mains = classNamesOf({ pattern: /<main\s+className="([^"]*)"/g });
    expect(mains.length).toBe(2);
    for (const classes of mains) {
      expect(tokens(classes)).toContain("lg:overflow-y-auto");
      expect(tokens(classes)).toContain("relative");
      expect(tokens(classes)).not.toContain("overflow-y-auto");
      // Wide content must not widen the document below lg.
      expect(tokens(classes)).toContain("max-lg:overflow-x-clip");
    }
    expect(source.match(/data-shell-scroll=""/g)?.length).toBe(2);
  });

  it("bounds the content height chain only from lg up", () => {
    const frame = classNamesOf({ pattern: /<div className="([^"]*max-w-7xl[^"]*)"/g });
    expect(frame.length).toBe(1);
    expect(tokens(frame[0] ?? "")).toContain("lg:min-h-0");
    expect(tokens(frame[0] ?? "")).not.toContain("min-h-0");
    // A fill-height page gets a definite height below lg.
    expect(frame[0]).toContain("[&:has([data-fill-height])]:h-[calc(100dvh-var(--shell-top-offset))]");
  });

  it("pins an opaque top bar below lg, under the top safe-area inset", () => {
    const topBar = read("shell/TopBar.tsx");
    const header = topBar.match(/<header[^>]*className="([^"]*)"/s)?.[1] ?? "";
    expect(topBar).toContain('data-shell-topbar=""');
    expect(tokens(header)).toContain("max-lg:sticky");
    expect(tokens(header)).toContain("max-lg:top-[env(safe-area-inset-top)]");
    expect(tokens(header)).toContain("bg-surface");
    // The inset is applied once, by the shell root (see mobile-safe-area.test.ts).
    expect(tokens(header)).not.toContain("max-md:pt-[env(safe-area-inset-top)]");
  });

  it("defines --shell-top-offset as 0 on desktop and the bar's bottom edge below lg", () => {
    const css = read("index.css");
    expect(css).toMatch(/:root\s*{\s*--shell-top-offset:\s*0px;\s*}/);
    expect(css).toMatch(
      /@media not all and \(min-width: 1024px\)\s*{\s*:root\s*{\s*--shell-top-offset:\s*calc\(3\.5rem \+ env\(safe-area-inset-top\)\);/,
    );
    expect(css).toContain("scroll-padding-top");
    expect(css).toMatch(/html,\s*\[data-shell-scroll\]\s*{\s*scroll-padding-bottom:\s*calc\(var\(--shell-bottom-offset, 0px\)/);
  });

  it("keeps the sidebar and a docked right panel pinned beside a document-scrolled page (md to lg)", () => {
    const sidebar = read("components/Sidebar.tsx");
    expect(sidebar).toContain("max-lg:sticky");
    expect(sidebar).toContain("max-lg:h-[calc(100dvh-env(safe-area-inset-top))]");
    expect(sidebar).toContain("max-lg:self-start");
    const panel = read("shell/right-panel.logic.ts");
    expect(panel).toContain("max-lg:sticky");
    expect(panel).toContain("max-lg:h-[calc(100dvh-var(--shell-top-offset))]");
  });

  it("keeps the kiosk wall a fixed frame with its own scroller at every width", () => {
    const kiosk = read("shell/KioskLayout.tsx");
    expect(kiosk).toContain('data-shell-scroll=""');
    expect(kiosk).toContain("h-dvh");
    expect(kiosk).toContain("overflow-y-auto");
  });
});
