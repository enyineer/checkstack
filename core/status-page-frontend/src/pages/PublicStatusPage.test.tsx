import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  guestPersona,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { StatusPageApi, statusPageAccess } from "@checkstack/status-page-common";
import { PublicStatusPageView } from "./PublicStatusPage";

afterEach(() => cleanup());

/** Anonymous visitors hold the published-page rule by default. */
const anonymous = () =>
  guestPersona({ rules: [statusPageAccess.published.qualifiedId] });

describe("Public status page", () => {
  it("reads the page for an anonymous visitor, and shows a failed read as an error", async () => {
    let calls = 0;
    const view = await renderPlugin({
      ui: <PublicStatusPageView slug="acme" />,
      as: anonymous(),
      apis: [
        mockApi(StatusPageApi, {
          getPublishedStatusPage: async () => {
            calls++;
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByText("This status page is not available right now.")).toBeTruthy();
    // The harness signs nobody in, and a public page tells even insiders nothing.
    expect(view.container.textContent).not.toContain("backend down");
    expect(view.queryByRole("button", { name: "Details" })).toBeNull();
    expect(view.queryByText("Status page not found")).toBeNull();
    expect(calls).toBeGreaterThan(0);
  });

  it("shows 'not found' without a call when public pages are switched off", async () => {
    const view = await renderPlugin({
      ui: <PublicStatusPageView slug="acme" />,
      as: guestPersona(),
      apis: [mockApi(StatusPageApi, {})],
    });
    expect(await view.findByText("Status page not found")).toBeTruthy();
    expect(view.calls).toEqual([]);
  });
});
