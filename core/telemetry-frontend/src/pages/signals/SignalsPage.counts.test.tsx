import { testPluginMetadata } from "@checkstack/common";
import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  adminPersona,
  cleanup,
  renderPlugin,
  TestGlobalScope,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  createFrontendPlugin,
  createSlotExtension,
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

/** The count the test tabs report as problems. */
const PROBLEMS = 1523;

function registerTabs({
  counted,
}: {
  counted: Record<string, number>;
}): Set<string> {
  const called = new Set<string>();
  const tabs = Object.entries(counted).map(([kind, total], index) => {
    const useTabCount = (args: SignalsTabCountArgs): SignalsTabCount => {
      expect(args.from).toBe("2026-12-15T12:00:00.000Z");
      called.add(kind);
      return total === PROBLEMS
        ? { count: total, label: "errors", problem: true }
        : { count: total, label: "metrics" };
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
    counted: { logs: PROBLEMS, metrics: 1363, traces: 2552 },
  });
  const view = await renderPlugin({
    ui: (
      <PerformanceProvider>
        <TestGlobalScope>
          <SignalsPage />
        </TestGlobalScope>
      </PerformanceProvider>
    ),
    as: userPersona({ rules: [] }),
  });
  expect(await view.findByText("logs tab body")).toBeTruthy();
  for (const total of ["1,523 errors", "1,363", "2,552"]) {
    expect(await view.findByText(total)).toBeTruthy();
  }
  // The number says what it counts (DEF-17).
  expect(view.getByLabelText("1,363 metrics")).toBeTruthy();
  expect([...called].toSorted()).toEqual(["logs", "metrics", "traces"]);
}

describe("the page", () => {
  it("links to the settings from the empty page, and never shows a dead button", async () => {
    const view = await renderPlugin({
      ui: (
        <TestGlobalScope>
          <SignalsPage />
        </TestGlobalScope>
      ),
      as: adminPersona(),
    });
    expect(await view.findByText("No logs, metrics or traces you can see")).toBeTruthy();
    expect(view.getByRole("link", { name: "Telemetry" }).getAttribute("href")).toBe(
      "/settings/telemetry",
    );
    expect(view.queryByRole("button", { name: "Open as query" })).toBeNull();
  });
});

describe("Tab counts", () => {
  it("counts every tab on first load, not only the open one", async () => {
    await expectEveryTabCounted({ lowPower: false });
  });

  // The reported bug: with "Reduce motion" on (app setting or OS), the page
  // counted only the open tab, so the others showed a number only once opened.
  it("counts every tab on a low-power device too", async () => {
    await expectEveryTabCounted({ lowPower: true });
  });
});
