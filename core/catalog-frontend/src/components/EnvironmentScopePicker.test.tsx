import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import { fireEvent } from "@testing-library/react";
import { cleanup, mockApi, renderPlugin, userPersona } from "@checkstack/test-utils-frontend";
import {
  DEFAULT_TIME_RANGE,
  GlobalScopeContext,
  type GlobalScopeController,
} from "@checkstack/frontend-api";
import { CatalogApi, catalogAccess } from "@checkstack/catalog-common";
import { EnvironmentScopePicker } from "./EnvironmentScopePicker";

afterEach(() => cleanup());

const settle = () => new Promise((resolve) => setTimeout(resolve, 50));

/** The picker in the app shell, with one environment chosen in the address. */
function open({
  rules = [catalogAccess.environment.read.qualifiedId],
  fails,
}: {
  rules?: string[];
  fails: boolean;
}) {
  const chosen: (string | undefined)[] = [];
  const controller: GlobalScopeController = {
    scope: {
      environmentId: "env-1",
      defaultEnvironmentId: undefined,
      timeRange: DEFAULT_TIME_RANGE,
      resolved: { start: new Date(0), end: new Date(0) },
      refreshSeconds: 0,
      now: new Date(0),
      paused: undefined,
      explicit: { environment: true, timeRange: false, refresh: false },
      setEnvironment: ({ environmentId }) => void chosen.push(environmentId),
      setTimeRange: () => {},
      setRefresh: () => {},
      pause: () => {},
      resume: () => {},
      refresh: () => {},
    },
    setPageDefaults: () => {},
    reportDefaultEnvironment: () => {},
  };
  const view = renderPlugin({
    ui: (
      <GlobalScopeContext.Provider value={controller}>
        <EnvironmentScopePicker />
      </GlobalScopeContext.Provider>
    ),
    as: userPersona({ rules }),
    apis: [
      mockApi(CatalogApi, {
        listEnvironments: async () => {
          if (fails) throw Object.assign(new Error("backend down"), { status: 500 });
          return [];
        },
      }),
    ],
  });
  return { view, chosen };
}

describe("EnvironmentScopePicker", () => {
  it("stays when the environments cannot be loaded, so the scope can be cleared", async () => {
    const { view: opening, chosen } = open({ fails: true });
    const view = await opening;
    fireEvent.click(await view.findByRole("button", { name: "Environment: One environment" }));
    expect(view.getByRole("alert").textContent).toContain("Could not load the environments.");
    expect(view.queryByText(/backend down/)).toBeNull();
    fireEvent.click(view.getByRole("option", { name: "All environments" }));
    expect(chosen).toEqual([undefined]);
  });

  it("is hidden without environments, and from someone who may not read them", async () => {
    const none = await open({ fails: false }).view;
    await settle();
    expect(none.queryByRole("button")).toBeNull();
    cleanup();
    const refused = await open({ rules: [], fails: true }).view;
    await settle();
    expect(refused.queryByRole("button")).toBeNull();
  });
});
