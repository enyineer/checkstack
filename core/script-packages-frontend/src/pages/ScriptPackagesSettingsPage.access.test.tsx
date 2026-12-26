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

const installState = ({
  status = "idle",
  totalSizeBytes = 0,
}: {
  status?: "idle" | "installing" | "ready" | "error";
  totalSizeBytes?: number;
} = {}) => ({
  status,
  lockfileHash: null,
  manifest: [],
  totalSizeBytes,
  lastInstalledAt: null,
  errorMessage: null,
});

const CLEAN_CHECK = {
  state: {
    lastRunAt: new Date("2026-12-01T10:00:00Z"),
    lockfileHash: null,
    total: 0,
    counts: { low: 0, moderate: 0, high: 0, critical: 0 },
    errorMessage: null,
  },
  advisories: [],
};

/** The list of allowed packages; every other read the page makes fails (named in an alert). */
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

const loadedApi = () =>
  mockApi(ScriptPackagesApi, {
    listPackages: async () => ({
      items: [{ name: "left-pad", version: "1.3.0", enabled: true }],
    }),
    getInstallState: async () => installState(),
    getAuditState: async () => CLEAN_CHECK,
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
    expect(view.queryByText("Check now")).toBeNull();
    expect(view.queryByLabelText("Remove left-pad")).toBeNull();
  });

  it("shows install, check and remove to a manager", async () => {
    const view = await renderPage({ rules: [MANAGE], api: loadedApi() });
    // One sentence for a clean check, no second box that says the same.
    expect((await view.findAllByText(/No known security problems/)).length).toBe(1);
    expect(await view.findByText("left-pad")).toBeTruthy();
    expect(view.queryByText("1.3.0")).not.toBeNull();
    expect(view.queryByText("Install now")).not.toBeNull();
    expect(view.queryByText("Check now")).not.toBeNull();
    expect(view.queryByLabelText("Remove left-pad")).not.toBeNull();
  });
});

describe("ScriptPackagesSettingsPage: no false all-clear", () => {
  it("shows a failed audit read as an error, never as no vulnerabilities", async () => {
    const view = await renderPage({ rules: [READ] });
    expect(await view.findByText("Could not load the result of the security check.")).toBeTruthy();
    expect(view.queryByText(/No known security problems/)).toBeNull();
    expect(view.queryByText("clean")).toBeNull();
    // The other failed reads are named too, not shown as "unknown".
    expect(await view.findByText("Could not load the installed packages.")).toBeTruthy();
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

describe("ScriptPackagesSettingsPage: nothing allowed yet", () => {
  const api = (state = installState()) =>
    mockApi(ScriptPackagesApi, {
      listPackages: async () => ({ items: [] }),
      getInstallState: async () => state,
      getAuditState: async () => CLEAN_CHECK,
      getRegistryConfig: async () => ({
        registryUrl: "https://registry.npmjs.org/",
        scopedRegistries: [],
        hasAuthToken: false,
        ignoreScripts: true,
      }),
      getSizeCapConfig: async () => ({ warnBytes: 150_000_000, blockBytes: 300_000_000 }),
      listSatelliteSyncState: async () => ({ items: [] }),
    });

  it("shows the first step only", async () => {
    const view = await renderPage({ rules: [MANAGE], api: api() });
    expect(await view.findByText("No packages yet")).toBeTruthy();
    expect(view.getByLabelText("Package")).toBeTruthy();
    for (const later of ["Installed", "Install now", "Security check", "Size limit"]) {
      expect(view.queryByText(later)).toBeNull();
    }
    // A company registry is needed before the first package can be found.
    (await view.findByText("Use the npm registry of your company")).click();
    expect(await view.findByLabelText("Address")).toBeTruthy();
  });

  it("still shows what is installed after the last package left the list", async () => {
    const view = await renderPage({
      rules: [MANAGE],
      api: api(installState({ status: "ready", totalSizeBytes: 5_000_000 })),
    });
    expect(await view.findByText("Installed")).toBeTruthy();
    expect(view.getByText("Install now")).toBeTruthy();
    expect(view.getByText("npm registry")).toBeTruthy();
    expect(view.getByText("Size limit")).toBeTruthy();
  });
});

describe("ScriptPackagesSettingsPage: removing a package", () => {
  it("asks first and says what happens to scripts", async () => {
    const view = await renderPage({ rules: [MANAGE] });
    (await view.findByLabelText("Remove left-pad")).click();
    expect(await view.findByText("Remove left-pad?")).toBeTruthy();
    expect(
      view.getByText("Scripts that import it stop working after the next installation."),
    ).toBeTruthy();
    expect(view.calls.some((call) => call.procedure === "removePackage")).toBe(false);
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
    // The rows are folded away: open them.
    (await view.findByText("Packages on satellites")).click();
    expect(await view.findByText("Frankfurt")).toBeTruthy();
    expect(view.queryByText("Unknown satellite")).not.toBeNull();
    expect(view.container.textContent).not.toContain(SAT_ID);
    expect(view.container.textContent).not.toContain(GONE_ID);
  });
});
