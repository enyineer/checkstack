import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { cleanup, fireEvent, mockApi, renderPlugin, waitFor } from "@checkstack/test-utils-frontend";
import { AuthApi } from "@checkstack/auth-common";
import {
  defineAlertType,
  defineNotificationTarget,
  NotificationApi,
  type FollowState,
} from "@checkstack/notification-common";
import { FollowButton } from "./FollowButton";

afterEach(() => cleanup());

const plugin = { pluginId: "health" };
const check = defineNotificationTarget({
  plugin,
  id: "check",
  resourceKind: "health check",
  keyOf: ({ id }: { id: string }) => id,
  labelOf: ({ id }: { id: string }) => id,
  linkOf: (id) => `/checks/${id}`,
});
const health = defineAlertType({
  plugin,
  id: "status",
  about: [check],
  label: "Health status",
  things: "health checks",
  description: "Turning unhealthy or healthy again.",
});

const title = (alertTypeId: string, name: string) => ({
  alertTypeId,
  ownerPlugin: "health",
  title: name,
  description: "",
  aboutTargetTypeIds: ["health.check"],
});

const open = async (state: Partial<FollowState>, ui: React.ReactElement) => {
  const view = await renderPlugin({
    ui,
    apis: [
      mockApi(AuthApi, {
        getMyTeams: async () => ({ teams: [], managedTeams: [] }),
      } as never),
      mockApi(NotificationApi, {
        getFollowStates: async () => [
          { targetTypeId: "x", resourceKey: "y", direct: null, alertTypes: [], ...state },
        ],
        listAlertTypes: async () => [title(health.id, "Health status"), title("inc.inc", "Incidents")],
        getUserDeliveryChannels: async () => [],
        setFollow: async () => {},
        unfollow: async () => {},
      } as never),
    ],
  });
  const settings = await view.findByRole("button", { name: /^Follow settings/ });
  await waitFor(() => expect(settings.hasAttribute("disabled")).toBe(false));
  fireEvent.click(settings);
  return view;
};

describe("the Follow button of a list page", () => {
  it("is about its own alerts: one alert type, its own title, its own switch", async () => {
    const view = await open(
      {
        direct: { mode: "follow", alertTypeIds: null, minImportance: "info" },
        alertTypes: [
          { alertTypeId: health.id, state: "following" },
          { alertTypeId: "inc.inc", state: "following" },
        ],
      },
      <FollowButton everything alertType={health} />,
    );
    expect(view.getByRole("button", { name: "Following health checks" })).toBeTruthy();
    expect(await view.findByText("All health checks")).toBeTruthy();
    expect(view.getAllByRole("checkbox")).toHaveLength(1);
    expect(view.queryByText("Incidents")).toBeNull();
    expect(view.getByRole("link", { name: "All my notification settings" })).toBeTruthy();
    // This follow is about more than this page, so its settings stay away.
    expect(view.queryByText("Only when at least")).toBeNull();

    fireEvent.click(view.getByRole("button", { name: "Unfollow" }));
    await waitFor(() =>
      expect(view.calls.find((call) => call.procedure === "setFollow")?.input).toMatchObject({
        setting: { mode: "follow", alertTypeIds: ["inc.inc"] },
      }),
    );
    expect(view.calls.some((call) => call.procedure === "unfollow")).toBe(false);
  });
});

describe("the Follow button of one thing", () => {
  it("says Following, and the menu says why", async () => {
    const via = { targetTypeId: "catalog.group", resourceKey: "g", label: "Production" };
    const view = await open(
      { direct: null, alertTypes: [{ alertTypeId: health.id, state: "following", via }] },
      <FollowButton target={check} resourceKey="c1" label="checkout-api" />,
    );
    expect(view.getByRole("button", { name: "Following: checkout-api" }).textContent).toBe("Following");
    expect(await view.findByText("You follow Production, so this one is included.")).toBeTruthy();
    expect(view.getByText("Turns off every alert about checkout-api.")).toBeTruthy();
    expect(view.container.ownerDocument.body.textContent).not.toMatch(/\bvia\b/);
  });
});
