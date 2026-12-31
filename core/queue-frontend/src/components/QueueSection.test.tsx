import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, describe, expect, it, mock } from "bun:test";
import { QueueApi, queueAccess, type QueuePluginDto } from "@checkstack/queue-common";
import * as realSignalFrontend from "@checkstack/signal-frontend";
import {
  act,
  cleanup,
  fireEvent,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";

const realSignalFrontendModule = { ...realSignalFrontend };
mock.module("@checkstack/signal-frontend", () => ({
  ...realSignalFrontendModule,
  useSignal: () => {},
}));
afterAll(() => {
  mock.module("@checkstack/signal-frontend", () => realSignalFrontendModule);
});
afterEach(() => cleanup());

const { QueueSection } = await import("./QueueSection");

const memory: QueuePluginDto = {
  id: "memory",
  label: "In-memory queue",
  capabilities: {
    distributed: false,
    persistent: false,
    recurring: true,
    delay: true,
    priority: true,
  },
  isDefault: true,
  configVersion: 1,
  configSchema: {
    type: "object",
    properties: { concurrency: { type: "number", title: "Jobs at the same time" } },
  },
};

const thresholds = { warningThreshold: 100, criticalThreshold: 500 };

const renderSection = ({
  plugins = [memory],
  severity = "none",
  skipped = false,
  warnings = [],
}: {
  plugins?: QueuePluginDto[];
  severity?: "none" | "warning";
  skipped?: boolean;
  warnings?: string[];
} = {}) => {
  const configuration = {
    pluginId: "memory",
    config: { concurrency: 10 },
    storedSecretFields: [],
    status: "active" as const,
  };
  const pending = severity === "none" ? 12 : 1204;
  const api = mockApi(QueueApi, {
    getPlugins: async () => plugins,
    getConfiguration: async () => configuration,
    updateConfiguration: async () => ({ ...configuration, warnings }),
    getLagStatus: async () => ({ pending, severity, thresholds }),
    getStats: async () => ({
      pending,
      delayed: 57,
      processing: 1,
      completed: 400,
      failed: 0,
      scope: "instance" as const,
      skipped: skipped
        ? [
            {
              label: "Send a message",
              queue: "q",
              consumerGroup: "g",
              count: 3,
              oldestDueAt: new Date(),
              lastSkippedAt: new Date(),
            },
          ]
        : [],
    }),
    listJobs: async () => ({ items: [], total: 0, hasMore: false }),
  });
  return renderPlugin({
    ui: <QueueSection canUpdate />,
    as: userPersona({ rules: [queueAccess.settings.manage.qualifiedId] }),
    apis: [api],
  });
};

/** Type into a controlled input (Bun + React quirk, see storedSecretMarker.test.tsx). */
const typeInto = (input: HTMLElement, value: string) => {
  act(() => {
    input.focus();
    fireEvent.focusIn(input);
  });
  fireEvent.change(input, { target: { value } });
  fireEvent.keyUp(input);
};

describe("QueueSection", () => {
  it("names the queue in use, never its id or an unknown plugin", async () => {
    const view = await renderSection();
    expect(await view.findByText(/You use: In-memory queue\./)).toBeTruthy();
    expect(view.container.textContent).not.toContain("Unknown");
  });

  it("says so in words when the queue in use is not installed any more", async () => {
    const view = await renderSection({ plugins: [] });
    expect(await view.findByText(/You use: a queue that is not installed\./)).toBeTruthy();
  });

  it("starts with one state and shows exactly one box, whatever else there is to say", async () => {
    const view = await renderSection({ severity: "warning", skipped: true });
    expect(await view.findByText("Running late, 1,204 jobs waiting")).toBeTruthy();
    expect(await view.findByText("3 old jobs left out last week")).toBeTruthy();
    expect(await view.findByText("Each server has its own queue")).toBeTruthy();
    expect(view.getAllByRole("alert")).toHaveLength(1);
  });

  it("keeps the tuning tips closed under Advanced", async () => {
    const view = await renderSection();
    const advanced = await view.findByRole("button", { name: /Advanced/ });
    expect(view.queryByText(/The processor is busy/)).toBeNull();
    fireEvent.click(advanced);
    expect(await view.findByText(/The processor is busy/)).toBeTruthy();
  });

  it("can be tested before saving, and says what saving does to the waiting jobs", async () => {
    const view = await renderSection();
    const field = await view.findByLabelText(/Jobs at the same time/);
    typeInto(field, "20");
    expect(
      await view.findByText(/When you save, waiting and scheduled jobs are kept/),
    ).toBeTruthy();
    expect(view.getByRole("button", { name: "Run test" }).hasAttribute("disabled")).toBe(false);
  });

  it("says so when jobs did not move, with the technical text on request", async () => {
    const view = await renderSection({ warnings: ['Not every waiting job of "Send exports" could be moved: timeout'] });
    const field = await view.findByLabelText(/Jobs at the same time/);
    typeInto(field, "20");
    fireEvent.click(view.getAllByRole("button", { name: "Save changes" })[0]!);
    expect(await view.findByText("The new queue is on, but not everything moved")).toBeTruthy();
    expect(view.queryByText(/Send exports/)).toBeNull();
    fireEvent.click(view.getByRole("button", { name: "Show details" }));
    expect(await view.findByText(/Not every waiting job of "Send exports"/)).toBeTruthy();
  });
});
