import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  adminPersona,
  cleanup,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import { resolveRoute } from "@checkstack/common";
import { notificationRoutes } from "@checkstack/notification-common";
import { NoChannelsNotice } from "./NoChannelsNotice";

afterEach(() => cleanup());

describe("NoChannelsNotice (no delivery channel switched on yet)", () => {
  it("links someone who can turn channels on to Notification routing", async () => {
    // Regression (UX critic H7): the admin on a fresh install read "An
    // administrator turns channels on" with no link, and First steps stalled.
    const view = await renderPlugin({ ui: <NoChannelsNotice />, as: adminPersona() });
    const link = view.getByRole("link", { name: "Turn on a channel" });
    expect(link.getAttribute("href")).toBe(
      resolveRoute(notificationRoutes.routes.routing),
    );
  });

  it("tells everyone else who turns channels on, without a dead link", async () => {
    const view = await renderPlugin({
      ui: <NoChannelsNotice />,
      as: userPersona({ rules: [] }),
    });
    expect(view.queryByRole("link")).toBeNull();
    expect(view.getByText(/Ask an administrator to turn one on/)).toBeTruthy();
  });
});
