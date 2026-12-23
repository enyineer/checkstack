import "@checkstack/test-utils-frontend/setup";
import { beforeEach, describe, expect, it, mock } from "bun:test";
import { render } from "@testing-library/react";
import { qualifyTipId } from "@checkstack/tips-common";
import { writeTipHeightHint } from "../hooks/tipHeightHints";

let state = {
  isDismissed: false,
  isLoading: true,
};
mock.module("../hooks/useTipState", () => ({
  useTipState: () => ({
    tipId: "demo.reserve",
    ...state,
    dismiss: () => {},
    reset: () => {},
  }),
}));

const { TipBanner } = await import("./TipBanner");
const plugin = { pluginId: "demo" };

function mount() {
  return render(
    <TipBanner
      plugin={plugin}
      id="reserve"
      gate={{ open: "test" }}
      title="Hello"
    />,
  );
}

/**
 * A tip banner lands after its answers arrive. While they load it must hold the
 * space it takes (last time on this device, else a typical banner), or the page
 * below it jumps when it lands.
 */
describe("TipBanner reserves its space while loading", () => {
  beforeEach(() => {
    localStorage.clear();
    state = { isDismissed: false, isLoading: true };
  });

  it("reserves a typical banner's height on a first visit", () => {
    const { container } = mount();
    const spacer = container.firstElementChild as HTMLElement;
    expect(spacer.getAttribute("aria-hidden")).toBe("true");
    expect(spacer.style.height).toBe("98px");
  });

  it("reserves the remembered height, and nothing for a banner hidden last time", () => {
    writeTipHeightHint({ tipId: qualifyTipId({ plugin, id: "reserve" }), height: 140 });
    expect(
      (mount().container.firstElementChild as HTMLElement).style.height,
    ).toBe("140px");
    document.body.innerHTML = "";
    writeTipHeightHint({ tipId: qualifyTipId({ plugin, id: "reserve" }), height: 0 });
    expect(mount().container.firstElementChild).toBeNull();
  });

  it("shows no space once the answer says it is dismissed", () => {
    state = { isDismissed: true, isLoading: false };
    expect(mount().container.firstElementChild).toBeNull();
  });
});
