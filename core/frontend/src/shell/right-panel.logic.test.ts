import { describe, expect, it } from "bun:test";
import {
  BOTTOM_DOCK_CLASS,
  DOCKED_PANEL_CLASS,
  resolvePanelPresentation,
  PANEL_PARAM,
  closePanelParams,
  matchesShortcut,
  panelParamsToCarry,
  pickPanelParams,
  togglePanelParams,
  withPanelParams,
} from "./right-panel.logic";

const key = (
  overrides: Partial<{
    key: string;
    metaKey: boolean;
    ctrlKey: boolean;
    altKey: boolean;
    shiftKey: boolean;
  }>,
) => ({
  key: "j",
  metaKey: false,
  ctrlKey: false,
  altKey: false,
  shiftKey: false,
  ...overrides,
});

describe("togglePanelParams", () => {
  it("opens a closed panel and keeps other params", () => {
    const next = togglePanelParams({
      params: new URLSearchParams("env=prod"),
      id: "assistant",
    });
    expect(next.get(PANEL_PARAM)).toBe("assistant");
    expect(next.get("env")).toBe("prod");
  });

  it("closes the panel when it is already open", () => {
    const next = togglePanelParams({
      params: new URLSearchParams("panel=assistant"),
      id: "assistant",
    });
    expect(next.has(PANEL_PARAM)).toBe(false);
  });

  it("switches to another panel", () => {
    const next = togglePanelParams({
      params: new URLSearchParams("panel=other"),
      id: "assistant",
    });
    expect(next.get(PANEL_PARAM)).toBe("assistant");
  });

  it("closePanelParams removes only the panel", () => {
    const next = closePanelParams({
      params: new URLSearchParams("panel=a&from=now-1h"),
    });
    expect(next.toString()).toBe("from=now-1h");
  });
});

describe("matchesShortcut", () => {
  it("accepts Cmd or Ctrl for mod", () => {
    expect(matchesShortcut({ shortcut: "mod+j", event: key({ metaKey: true }) })).toBe(true);
    expect(matchesShortcut({ shortcut: "mod+j", event: key({ ctrlKey: true }) })).toBe(true);
  });

  it("rejects a missing modifier, an extra modifier or another key", () => {
    expect(matchesShortcut({ shortcut: "mod+j", event: key({}) })).toBe(false);
    expect(
      matchesShortcut({ shortcut: "mod+j", event: key({ metaKey: true, shiftKey: true }) }),
    ).toBe(false);
    expect(
      matchesShortcut({ shortcut: "mod+j", event: key({ metaKey: true, key: "k" }) }),
    ).toBe(false);
  });
});

describe("DOCKED_PANEL_CLASS", () => {
  it("is full width below sm and capped to its container, never a fixed 380px overflow", () => {
    expect(DOCKED_PANEL_CLASS).toContain("max-sm:w-full");
    expect(DOCKED_PANEL_CLASS).toContain("max-sm:inset-0");
    expect(DOCKED_PANEL_CLASS).toContain("max-w-full");
  });
});

describe("closing a panel", () => {
  it("drops the panel and the params it owns, and keeps the page's own", () => {
    expect(
      closePanelParams({
        params: new URLSearchParams("panel=tour&chapter=systems&view=list"),
        keepParams: ["chapter"],
      }).toString(),
    ).toBe("view=list");
  });
});

describe("keeping a panel open across navigation", () => {
  const sp = (query: string) => new URLSearchParams(query);

  it("picks the panel and the params it owns, nothing else", () => {
    expect(
      pickPanelParams({
        params: sp("panel=tour&chapter=systems&filter=down"),
        keepParams: ["chapter"],
      }),
    ).toBe("panel=tour&chapter=systems");
    expect(pickPanelParams({ params: sp("panel=assistant&q=x") })).toBe(
      "panel=assistant",
    );
    expect(pickPanelParams({ params: sp("chapter=systems") })).toBeUndefined();
  });

  it("carries the open panel onto a page a link opened without it", () => {
    // Clicking the sidebar entry the tour highlights: /systems has no ?panel=.
    const open = "panel=tour&chapter=systems";
    for (const navigationType of ["PUSH", "REPLACE"] as const) {
      expect(
        panelParamsToCarry({ params: sp(""), navigationType, open }),
      ).toBe(open);
    }
    expect(
      withPanelParams({ params: sp("view=list"), carried: open }).toString(),
    ).toBe("view=list&panel=tour&chapter=systems");
  });

  it("does not carry after Back/Forward, a close, or when the URL names a panel", () => {
    const open = "panel=tour&chapter=systems";
    expect(
      panelParamsToCarry({ params: sp(""), navigationType: "POP", open }),
    ).toBeUndefined();
    // close() clears the remembered panel before it drops ?panel=.
    expect(
      panelParamsToCarry({ params: sp(""), navigationType: "REPLACE", open: undefined }),
    ).toBeUndefined();
    expect(
      panelParamsToCarry({
        params: sp("panel=assistant"),
        navigationType: "PUSH",
        open,
      }),
    ).toBeUndefined();
  });
});

describe("resolvePanelPresentation", () => {
  const cases = [
    // [declared, isMobile, isNarrow, expected]
    ["sheet", true, true, "sheet"],
    ["sheet", false, true, "docked"],
    ["sheet", false, false, "docked"],
    ["bottom-dock", true, true, "bottom-dock"],
    ["bottom-dock", false, true, "bottom-dock"],
    ["bottom-dock", false, false, "docked"],
  ] as const;
  for (const [declared, isMobile, isNarrow, expected] of cases) {
    it(`${declared} at mobile=${isMobile} narrow=${isNarrow} is ${expected}`, () => {
      expect(
        resolvePanelPresentation({
          mobilePresentation: declared,
          isMobile,
          isNarrow,
        }),
      ).toBe(expected);
    });
  }

  it("the dock is opaque, non-modal and bounded to 45% of the viewport", () => {
    expect(BOTTOM_DOCK_CLASS).toContain("bg-card");
    expect(BOTTOM_DOCK_CLASS).toContain("max-h-[45dvh]");
    expect(BOTTOM_DOCK_CLASS).toContain("env(safe-area-inset-bottom)");
    expect(BOTTOM_DOCK_CLASS).not.toContain("inset-0");
  });
});
