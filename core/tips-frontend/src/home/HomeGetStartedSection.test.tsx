import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it, mock } from "bun:test";
import { fireEvent } from "@testing-library/react";
import {
  cleanup,
  guestPersona,
  mockApi,
  renderPlugin,
} from "@checkstack/test-utils-frontend";
import { filterReadableExtensions } from "@checkstack/frontend-api";
import { TipsApi } from "@checkstack/tips-common";
import { tipsPlugin } from "../index";
import { HomeGetStartedSection } from "./HomeGetStartedSection";
import { HomeGetStartedView } from "./HomeGetStartedView";
import { getStartedView, type GetStartedStep } from "./get-started.logic";

afterEach(() => cleanup());

const now = new Date("2026-06-10T12:00:00Z");
const step = (id: string, done?: boolean): GetStartedStep => ({
  id,
  title: `Do ${id}`,
  href: `/${id}`,
  done,
});
const viewOf = (over: Partial<Parameters<typeof getStartedView>[0]> = {}) =>
  getStartedView({
    steps: [step("add-system", true), step("attach-check", false), step("connect-channel")],
    accountCreatedAt: new Date("2026-06-08T00:00:00Z"),
    now,
    dismissed: false,
    teamCount: 1,
    ...over,
  });

describe("HomeGetStartedView", () => {
  it("lists the steps as deep links with progress and a Not now button", async () => {
    const onDismiss = mock(() => {});
    const view = await renderPlugin({
      ui: (
        <HomeGetStartedView view={viewOf()} collapsed={false} onCollapsedChange={() => {}} onDismiss={onDismiss} />
      ),
    });
    expect(view.getByText("1/3")).toBeTruthy();
    // Rendered through the shared Home section frame.
    expect(view.container.querySelector('[data-section-frame="card"]')).not.toBeNull();
    expect(view.getByText("Do attach-check").closest("a")?.getAttribute("href")).toBe("/attach-check");
    expect(view.getAllByRole("img", { name: "Done" })).toHaveLength(1);
    fireEvent.click(view.getByText("Not now"));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it("tells a person with no team and no way to add systems to ask their admin", async () => {
    const view = await renderPlugin({
      ui: (
        <HomeGetStartedView
          view={viewOf({ teamCount: 0, steps: [step("connect-channel")] })}
          collapsed={false}
          onCollapsedChange={() => {}}
          onDismiss={() => {}}
        />
      ),
    });
    expect(view.getByText("Ask your admin to add you to a team.")).toBeTruthy();
  });

  it("folds to its header, 'Get started 2/5', whose toggle unfolds it", async () => {
    const onExpand = mock(() => {});
    const five = ["a", "b", "c", "d", "e"].map((id, index) => step(id, index < 2 ? true : false));
    const view = await renderPlugin({
      ui: (
        <HomeGetStartedView
          view={viewOf({ steps: five })}
          collapsed
          onCollapsedChange={onExpand}
          onDismiss={() => {}}
        />
      ),
    });
    expect(view.getByText("Get started")).toBeTruthy();
    expect(view.getByText("2/5")).toBeTruthy();
    expect(view.queryByText("Not now")).toBeNull();
    const toggle = view.getByRole("button", { name: "Get started" });
    expect(toggle.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(toggle);
    expect(onExpand).toHaveBeenCalledWith(false);
  });
});

describe("HomeGetStartedSection", () => {
  it("renders nothing and reads no tour state for a guest", async () => {
    const view = await renderPlugin({
      ui: (
        <div data-testid="host">
          <HomeGetStartedSection collapsed={false} setCollapsed={() => {}} />
        </div>
      ),
      as: guestPersona(),
      apis: [mockApi(TipsApi, {})],
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(view.getByTestId("host").textContent).toBe("");
    expect(view.calls.filter((call) => call.pluginId === TipsApi.pluginId)).toHaveLength(0);
  });

  it("is a hideable lower-band section the shell drops for a guest", () => {
    const extension = (tipsPlugin.extensions ?? []).find((e) => e.id.endsWith("home.get-started"));
    expect(extension?.metadata).toMatchObject({ band: "lower", title: "Get started", hideable: true });
    expect(
      filterReadableExtensions({
        extensions: extension ? [extension] : [],
        principal: guestPersona().principal,
      }),
    ).toEqual([]);
  });
});
