import "@checkstack/test-utils-frontend/setup";
import { afterAll, afterEach, describe, expect, it, mock } from "bun:test";
import {
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import * as realSignalFrontend from "@checkstack/signal-frontend";
import {
  ScriptPackagesApi,
  scriptPackagesAccess,
} from "@checkstack/script-packages-common";

// Snapshot the real module before mocking so it can be restored. The page's
// live audit refresh needs the signal socket, which a unit test has none of.
const realSignalFrontendModule = { ...realSignalFrontend };
mock.module("@checkstack/signal-frontend", () => ({
  ...realSignalFrontendModule,
  useSignal: () => {},
}));

afterAll(() => {
  mock.module("@checkstack/signal-frontend", () => realSignalFrontendModule);
});
afterEach(() => cleanup());

const { ScriptPackagesSettingsPage } = await import(
  "./ScriptPackagesSettingsPage"
);

const READ = scriptPackagesAccess.read.qualifiedId;
const MANAGE = scriptPackagesAccess.manage.qualifiedId;

const failing = async (): Promise<never> => {
  throw new Error("backend down");
};

/** The allowlist read; every other read the page makes fails (named in an alert). */
const packagesApi = ({
  listPackages = async () => ({
    items: [{ name: "left-pad", version: "1.3.0", enabled: true }],
  }),
}: {
  listPackages?: () => Promise<{
    items: { name: string; version: string; enabled: boolean }[];
  }>;
} = {}) =>
  mockApi(ScriptPackagesApi, {
    listPackages,
    getAuditState: failing,
  });

const renderPage = ({
  rules,
  api = packagesApi(),
}: {
  rules: string[];
  api?: ReturnType<typeof packagesApi>;
}) =>
  renderPlugin({
    ui: <ScriptPackagesSettingsPage />,
    as: userPersona({ rules }),
    apis: [api],
  });

describe("ScriptPackagesSettingsPage: read-only for the read rule", () => {
  it("shows the allowlist but no control that changes anything to a reader", async () => {
    const view = await renderPage({ rules: [READ] });
    expect(await view.findByText("left-pad")).toBeTruthy();
    expect(view.queryByText("1.3.0")).not.toBeNull();
    expect(view.queryByText("Install now")).toBeNull();
    expect(view.queryByText("Audit now")).toBeNull();
    expect(view.queryByLabelText("Remove left-pad")).toBeNull();
  });

  it("shows install, audit and remove to a manager", async () => {
    const view = await renderPage({ rules: [MANAGE] });
    expect(await view.findByText("left-pad")).toBeTruthy();
    expect(view.queryByText("1.3.0")).not.toBeNull();
    expect(view.queryByText("Install now")).not.toBeNull();
    expect(view.queryByText("Audit now")).not.toBeNull();
    expect(view.queryByLabelText("Remove left-pad")).not.toBeNull();
  });
});

describe("ScriptPackagesSettingsPage: no false all-clear", () => {
  it("shows a failed audit read as an error, never as no vulnerabilities", async () => {
    const view = await renderPage({ rules: [READ] });
    expect(await view.findByText("Could not load the audit findings.")).toBeTruthy();
    expect(view.queryByText(/No known vulnerabilities/)).toBeNull();
    expect(view.queryByText("clean")).toBeNull();
    // The value-only reads that failed are named, not shown as "unknown".
    expect(await view.findByText("Could not load some settings.")).toBeTruthy();
  });

  it("shows a failed allowlist read as an error, never as no packages", async () => {
    const view = await renderPage({
      rules: [READ],
      api: packagesApi({ listPackages: failing }),
    });
    expect(await view.findByText("Could not load the packages.")).toBeTruthy();
    expect(view.queryByText(/No packages yet/)).toBeNull();
  });
});

describe("ScriptPackagesSettingsPage: satellite sync rows", () => {
  const SAT_ID = "6f1c2a0e-1111-4222-8333-444455556666";
  const GONE_ID = "9a8b7c6d-1111-4222-8333-444455557777";
  const row = (satelliteId: string, satelliteName: string | null) => ({
    satelliteId,
    satelliteName,
    lockfileHash: null,
    status: "ready" as const,
    errorMessage: null,
    syncedAt: null,
  });

  it("names the satellite and falls back to 'Unknown satellite', never the id", async () => {
    const api = mockApi(ScriptPackagesApi, {
      listPackages: async () => ({ items: [] }),
      getAuditState: failing,
      listSatelliteSyncState: async () => ({
        items: [row(SAT_ID, "Frankfurt"), row(GONE_ID, null)],
      }),
    });
    const view = await renderPage({ rules: [READ], api });
    // Rows live in a collapsed accordion: open it.
    (await view.findByText("Satellite sync")).click();
    expect(await view.findByText("Frankfurt")).toBeTruthy();
    expect(view.queryByText("Unknown satellite")).not.toBeNull();
    expect(view.container.textContent).not.toContain(SAT_ID);
    expect(view.container.textContent).not.toContain(GONE_ID);
  });
});
