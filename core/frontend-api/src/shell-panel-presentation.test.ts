import { describe, expect, it } from "bun:test";
import {
  DEFAULT_PANEL_MOBILE_PRESENTATION,
  resolveMobilePresentation,
} from "./slots";
import { isNavAnchor, revealTarget } from "./shell-navigation";

describe("resolveMobilePresentation", () => {
  it("defaults to the modal sheet so existing panels are unchanged", () => {
    expect(DEFAULT_PANEL_MOBILE_PRESENTATION).toBe("sheet");
    expect(resolveMobilePresentation({ metadata: undefined })).toBe("sheet");
    expect(resolveMobilePresentation({ metadata: {} })).toBe("sheet");
  });
  it("honours a declared bottom dock", () => {
    expect(
      resolveMobilePresentation({
        metadata: { mobilePresentation: "bottom-dock" },
      }),
    ).toBe("bottom-dock");
  });
});

describe("navigation anchors", () => {
  it("recognises sidebar anchors only", () => {
    expect(isNavAnchor({ anchor: "nav:route:incident.list" })).toBe(true);
    expect(isNavAnchor({ anchor: "incident.create" })).toBe(false);
  });
  it("splits an anchor into kind and id", () => {
    expect(revealTarget({ anchor: "nav:route:incident.list" })).toEqual({
      kind: "route",
      id: "incident.list",
    });
    expect(revealTarget({ anchor: "nav:node:systems" })).toEqual({
      kind: "node",
      id: "systems",
    });
    expect(revealTarget({ anchor: "nav:settings:auth.users" })).toEqual({
      kind: "settings",
      id: "auth.users",
    });
    expect(revealTarget({ anchor: "nav:bogus:x" })).toBeUndefined();
    expect(revealTarget({ anchor: "nav:route:" })).toBeUndefined();
    expect(revealTarget({ anchor: "incident.create" })).toBeUndefined();
  });
});
