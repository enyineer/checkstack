import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { Link, useLocation } from "react-router";
import {
  ShellRightPanelSlot,
  createFrontendPlugin,
  extensionScope,
} from "@checkstack/frontend-api";
import { renderPlugin } from "@checkstack/test-utils-frontend";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import { definePluginMetadata } from "@checkstack/common";
import { RightPanel, useRightPanels } from "./RightPanel";

const metadata = definePluginMetadata({ pluginId: "panel-demo", title: "Panel demo" });
const ext = extensionScope({ plugin: metadata });
const plugin = createFrontendPlugin({
  metadata,
  extensions: [
    ext.slot(ShellRightPanelSlot, {
      id: "demo",
      component: () => <Link to="/elsewhere">link in the panel</Link>,
      metadata: { id: "demo", label: "Demo" },
    }),
  ],
});

const realMatchMedia = globalThis.matchMedia;

/** A phone: every `max-width` query matches. */
function setPhone(phone: boolean): void {
  globalThis.matchMedia = ((query: string) => ({
    matches: phone && query.includes("max-width"),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof globalThis.matchMedia;
}

afterEach(() => {
  cleanup();
  hostPluginRegistry.reset();
  globalThis.matchMedia = realMatchMedia;
});

function Shell() {
  const panels = useRightPanels();
  const { pathname, search } = useLocation();
  return (
    <>
      <button type="button" onClick={() => panels.toggle("demo")}>
        toggle
      </button>
      <span data-testid="where">{`${pathname}${search}`}</span>
      <RightPanel {...panels} />
    </>
  );
}

async function openPanelAndFollowLink() {
  hostPluginRegistry.register(plugin);
  const view = await renderPlugin({ ui: <Shell /> });
  fireEvent.click(view.getByText("toggle"));
  fireEvent.click(await view.findByText("link in the panel"));
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
  return view;
}

describe("the right panel and navigation", () => {
  it("closes on a phone, where it covers the page it was left for", async () => {
    setPhone(true);
    const view = await openPanelAndFollowLink();
    await waitFor(() => expect(view.queryByText("link in the panel")).toBeNull());
    expect(view.getByTestId("where").textContent).toBe("/elsewhere");
  });

  it("stays docked beside the new page on a desktop", async () => {
    setPhone(false);
    const view = await openPanelAndFollowLink();
    expect(view.getByText("link in the panel")).toBeTruthy();
    expect(view.getByTestId("where").textContent).toBe("/elsewhere?panel=demo");
  });
});
