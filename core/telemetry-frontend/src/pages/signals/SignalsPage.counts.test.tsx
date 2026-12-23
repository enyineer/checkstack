import { testPluginMetadata } from "@checkstack/common";
import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  cleanup,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  createFrontendPlugin,
  createSlotExtension,
  GlobalScopeContext,
  type GlobalScopeController,
} from "@checkstack/frontend-api";
import { hostPluginRegistry } from "@checkstack/frontend-api/host";
import {
  SignalsExplorerTabSlot,
  type SignalsTabCount,
  type SignalsTabCountArgs,
} from "@checkstack/telemetry-common";
import { PerformanceProvider, REDUCE_MOTION_STORAGE_KEY } from "@checkstack/ui";
import { SignalsPage } from "./SignalsPage";

/**
 * Regression: the tab counts loaded only once a tab was opened (the shell held
 * the other tabs back until the open tab's count arrived, and skipped them on a
 * low-power device). Every counted tab must show its number on first load.
 */

afterEach(() => {
  cleanup();
  hostPluginRegistry.reset();
  localStorage.removeItem(REDUCE_MOTION_STORAGE_KEY);
});

const noop = () => {};
const at = new Date("2026-12-16T12:00:00Z");
const scopeController: GlobalScopeController = {
  scope: {
    environmentId: undefined,
    defaultEnvironmentId: undefined,
    timeRange: { from: "now-24h", to: "now" },
    resolved: { start: new Date(at.getTime() - 86_400_000), end: at },
    refreshSeconds: 0,
    now: at,
    paused: undefined,
    explicit: { environment: false, timeRange: false, refresh: false },
    setEnvironment: noop,
    setTimeRange: noop,
    setRefresh: noop,
    pause: noop,
    resume: noop,
    refresh: noop,
  },
  setPageDefaults: noop,
  reportDefaultEnvironment: noop,
};

function registerTabs({
  counted,
}: {
  counted: Record<string, number>;
}): Set<string> {
  const called = new Set<string>();
  const tabs = Object.entries(counted).map(([kind, total], index) => {
    const useTabCount = (args: SignalsTabCountArgs): SignalsTabCount => {
      expect(args.from).toBe(scopeController.scope.resolved.start.toISOString());
      called.add(kind);
      return { total };
    };
    return createSlotExtension(SignalsExplorerTabSlot, {
      id: `signals-count-test.${kind}`,
      component: () => <p>{kind} tab body</p>,
      metadata: {
        kind,
        label: kind,
        order: index,
        supportedFilters: [],
        gate: { signedIn: true },
        useTabCount,
      },
    });
  });
  hostPluginRegistry.register(
    createFrontendPlugin({
      metadata: testPluginMetadata({ pluginId: "signals-count-test" }),
      extensions: tabs,
    }),
  );
  return called;
}

async function expectEveryTabCounted({ lowPower }: { lowPower: boolean }) {
  if (lowPower) localStorage.setItem(REDUCE_MOTION_STORAGE_KEY, "true");
  const called = registerTabs({
    counted: { logs: 1523, metrics: 1363, traces: 2552 },
  });
  const view = await renderPlugin({
    ui: (
      <PerformanceProvider>
        <GlobalScopeContext.Provider value={scopeController}>
          <SignalsPage />
        </GlobalScopeContext.Provider>
      </PerformanceProvider>
    ),
    as: userPersona({ rules: [] }),
  });
  expect(await view.findByText("logs tab body")).toBeTruthy();
  for (const total of ["1523", "1363", "2552"]) {
    expect(await view.findByText(total)).toBeTruthy();
  }
  expect([...called].toSorted()).toEqual(["logs", "metrics", "traces"]);
}

describe("Signals tab counts", () => {
  it("counts every tab on first load, not only the open one", async () => {
    await expectEveryTabCounted({ lowPower: false });
  });

  // The reported bug: with "Reduce motion" on (app setting or OS), the page
  // counted only the open tab, so the others showed a number only once opened.
  it("counts every tab on a low-power device too", async () => {
    await expectEveryTabCounted({ lowPower: true });
  });
});
