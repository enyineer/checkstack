import { describe, expect, it } from "bun:test";
import {
  shouldCloseOnLinkClick,
  shouldCloseOnLocationChange,
  type OverlayLinkClick,
} from "./closeOnNavigate.logic";

const change = (
  from: { pathname: string | undefined; open: boolean },
  to: { pathname: string | undefined; open: boolean },
) => shouldCloseOnLocationChange({ previous: from, next: to });

describe("shouldCloseOnLocationChange", () => {
  it("closes an open overlay when the pathname changes", () => {
    expect(change({ pathname: "/a", open: true }, { pathname: "/b", open: true })).toBe(true);
  });

  it("keeps it on the same pathname (query and hash changes)", () => {
    expect(change({ pathname: "/a", open: true }, { pathname: "/a", open: true })).toBe(false);
  });

  it("keeps an overlay the navigation itself opened", () => {
    expect(change({ pathname: "/a", open: false }, { pathname: "/b", open: true })).toBe(false);
  });

  it("does nothing once the handler has closed it", () => {
    expect(change({ pathname: "/a", open: true }, { pathname: "/b", open: false })).toBe(false);
  });

  it("does nothing outside a router", () => {
    expect(change({ pathname: undefined, open: true }, { pathname: undefined, open: true })).toBe(false);
  });
});

const plain: OverlayLinkClick = {
  button: 0,
  metaKey: false,
  ctrlKey: false,
  shiftKey: false,
  altKey: false,
  href: "/notifications",
  target: "",
  download: false,
  keepsOverlay: false,
};

const clicked = (over: Partial<OverlayLinkClick>, pathname: string | undefined = "/notifications") =>
  shouldCloseOnLinkClick({ click: { ...plain, ...over }, pathname });

describe("shouldCloseOnLinkClick", () => {
  it("closes on a link to the page already shown, with or without query and hash", () => {
    expect(clicked({})).toBe(true);
    expect(clicked({ href: "/notifications?unread=true" })).toBe(true);
    expect(clicked({ href: "/notifications#top" })).toBe(true);
    expect(clicked({ href: "/a%20b" }, "/a b")).toBe(true);
    expect(clicked({ target: "_self" })).toBe(true);
  });

  it("leaves another pathname to the location change, so a held navigation closes nothing", () => {
    expect(clicked({ href: "/systems" })).toBe(false);
  });

  it.each<[string, Partial<OverlayLinkClick>]>([
    ["a middle click", { button: 1 }],
    ["cmd", { metaKey: true }],
    ["ctrl", { ctrlKey: true }],
    ["shift", { shiftKey: true }],
    ["alt", { altKey: true }],
    ["a new tab", { target: "_blank" }],
    ["a download", { download: true }],
    ["a link marked to keep the overlay", { keepsOverlay: true }],
    ["a jump inside the overlay", { href: "#field-name" }],
    ["an external link", { href: "https://example.com/notifications" }],
    ["a protocol-relative link", { href: "//example.com/notifications" }],
    ["a mail address", { href: "mailto:team@example.com" }],
  ])("keeps the overlay for %s", (_name, over) => {
    expect(clicked(over)).toBe(false);
  });

  it("does nothing outside a router", () => {
    expect(shouldCloseOnLinkClick({ click: plain, pathname: undefined })).toBe(false);
  });
});
