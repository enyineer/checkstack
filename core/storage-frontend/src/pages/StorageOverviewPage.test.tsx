import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  act,
  cleanup,
  mockApi,
  renderPlugin,
  userPersona,
} from "@checkstack/test-utils-frontend";
import {
  StorageApi,
  storageAccess,
  type AdapterInfo,
  type MoveState,
  type StorageOverview,
} from "@checkstack/storage-common";
import { AdapterSetup } from "./AdapterSetupPage";
import { StorageOverviewPage } from "./StorageOverviewPage";

afterEach(() => cleanup());

const adapter = (
  overrides: Partial<AdapterInfo> & { id: string },
): AdapterInfo => ({
  displayName: overrides.id,
  description: "An adapter",
  sizeClasses: ["small", "large"],
  capabilities: {
    maxObjectBytes: null,
    supportsMultipart: true,
    sharedAcrossPods: "yes",
    defaultFor: [],
  },
  requirements: ["A bucket"],
  pros: ["Fast"],
  cons: ["Costs"],
  configSchema: { type: "object", properties: {} },
  storedSecretFields: [],
  configured: true,
  ...overrides,
});

const postgres = adapter({
  id: "postgres",
  displayName: "Postgres",
  sizeClasses: ["small"],
  capabilities: {
    maxObjectBytes: 25 * 1024 * 1024,
    supportsMultipart: false,
    sharedAcrossPods: "yes",
    defaultFor: [],
  },
});
const local = adapter({
  id: "local",
  displayName: "Local folder",
  capabilities: {
    maxObjectBytes: null,
    supportsMultipart: false,
    sharedAcrossPods: "verify",
    defaultFor: [],
  },
  configSchema: {
    type: "object",
    properties: { directory: { type: "string", title: "Directory" } },
  },
});

const idle = (sizeClass: "small" | "large"): MoveState => ({
  sizeClass,
  status: "idle",
  target: null,
  total: 0,
  moved: 0,
  bytesMoved: 0,
  error: null,
  startedAt: null,
  finishedAt: null,
});

const gc = {
  lastRunAt: null,
  lastDeleted: 0,
  lastBytesReclaimed: 0,
  totalBytesReclaimed: 0,
};

const overview = (
  overrides: Partial<StorageOverview> = {},
): StorageOverview => ({
  classes: [
    {
      sizeClass: "small",
      adapterId: "postgres",
      isDefault: true,
      state: "ready",
    },
    {
      sizeClass: "large",
      adapterId: null,
      isDefault: false,
      state: "unconfigured",
      message:
        "No large-file storage is configured. Choose S3-compatible storage or a local folder.",
    },
  ],
  adapters: [postgres, local],
  namespaces: [
    {
      id: "script-packages",
      title: "Script packages",
      sizeClass: "small",
      description: "Script package archives",
      activeAdapterId: "postgres",
      objects: 2,
      bytes: 2048,
      byAdapter: [{ adapterId: "postgres", objects: 2, bytes: 2048 }],
      gc,
      gcAvailable: true,
    },
  ],
  moves: [idle("small"), idle("large")],
  visibility: [],
  ...overrides,
});

const admin = userPersona({
  rules: [storageAccess.read.qualifiedId, storageAccess.manage.qualifiedId],
});

const render = (data: StorageOverview) =>
  renderPlugin({
    ui: <StorageOverviewPage />,
    as: admin,
    apis: [mockApi(StorageApi, { getOverview: async () => data })],
  });

describe("Settings > Storage", () => {
  it("says large-file storage is not configured and never offers Postgres for it", async () => {
    const view = await render(overview());
    expect(
      await view.findByText("No large-file storage is configured"),
    ).toBeTruthy();
    expect(
      view.getByText("Postgres holds small files only (25 MB per file)."),
    ).toBeTruthy();
    expect(view.getByText("Large files")).toBeTruthy();
  });

  it("shows a running move with live progress", async () => {
    const view = await render(
      overview({
        classes: [
          {
            sizeClass: "small",
            adapterId: "postgres",
            isDefault: true,
            state: "ready",
          },
          {
            sizeClass: "large",
            adapterId: "local",
            isDefault: false,
            state: "ready",
          },
        ],
        moves: [
          idle("small"),
          {
            ...idle("large"),
            status: "running",
            target: "local",
            total: 4,
            moved: 1,
            bytesMoved: 1024,
          },
        ],
      }),
    );
    const bar = await view.findByRole("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("25");
    expect(view.getByText("1 of 4 (25%)")).toBeTruthy();
  });

  it("offers to move files that sit on another adapter", async () => {
    const view = await render(
      overview({
        classes: [
          {
            sizeClass: "small",
            adapterId: "postgres",
            isDefault: true,
            state: "ready",
          },
          {
            sizeClass: "large",
            adapterId: "local",
            isDefault: false,
            state: "ready",
          },
        ],
        namespaces: [
          {
            id: "models",
            title: "Models",
            sizeClass: "large",
            description: "Speech models",
            activeAdapterId: "local",
            objects: 3,
            bytes: 3000,
            byAdapter: [{ adapterId: "s3", objects: 3, bytes: 3000 }],
            gc,
            gcAvailable: false,
          },
        ],
      }),
    );
    expect(await view.findByText(/Move 3 files to Local folder/)).toBeTruthy();
    const cleanUp = view.getByRole("button", {
      name: /Clean up unused files/,
    }) as HTMLButtonElement;
    expect(cleanUp.disabled).toBe(true);
  });

  it("warns, naming who cannot see whom, when instances do not share the folder", async () => {
    const pod = (podId: string, missing: string[]) => ({
      podId,
      thisPod: podId === "pod-a",
      lastSeenAt: new Date(),
      seesPodIds: [podId],
      missingPodIds: missing,
    });
    const view = await render(
      overview({
        visibility: [
          {
            adapterId: "local",
            sizeClasses: ["large"],
            allVisible: false,
            warning: "Mount the same shared volume on every instance.",
            pods: [pod("pod-a", ["pod-b"]), pod("pod-b", ["pod-a"])],
          },
        ],
      }),
    );
    expect(
      await view.findByText(
        "2 of 2 instances cannot see the files of the others.",
      ),
    ).toBeTruthy();
    expect(view.container.textContent).toMatch(/This server cannot see pod-b/);
    expect(view.container.textContent).toMatch(/pod-b cannot see pod-a/);
  });

  it("shows success when every instance sees the folder", async () => {
    const pod = (podId: string) => ({
      podId,
      thisPod: false,
      lastSeenAt: new Date(),
      seesPodIds: ["pod-a", "pod-b"],
      missingPodIds: [],
    });
    const view = await render(
      overview({
        visibility: [
          {
            adapterId: "local",
            sizeClasses: ["large"],
            allVisible: true,
            pods: [pod("pod-a"), pod("pod-b")],
          },
        ],
      }),
    );
    expect(
      await view.findByText("All 2 instances see the same folder."),
    ).toBeTruthy();
  });

  it("shows a failed read as an error, never as empty storage", async () => {
    const view = await renderPlugin({
      ui: <StorageOverviewPage />,
      as: admin,
      apis: [
        mockApi(StorageApi, {
          getOverview: async () => {
            throw new Error("backend down");
          },
        }),
      ],
    });
    expect(await view.findByText(/Could not load the storage/)).toBeTruthy();
    expect(view.queryByText("Small files")).toBeNull();
  });

  it("calls nothing for a caller who may not read storage", async () => {
    const view = await renderPlugin({
      ui: <StorageOverviewPage />,
      as: userPersona({ rules: [] }),
      apis: [mockApi(StorageApi, {})],
    });
    expect(await view.findByText("You cannot see storage")).toBeTruthy();
    expect(view.calls.filter((call) => call.pluginId === "storage")).toEqual(
      [],
    );
  });
});

describe("Settings > Storage > adapter setup", () => {
  it("names the failing step of a connection test and the message it gave", async () => {
    const view = await renderPlugin({
      ui: <AdapterSetup adapterId="local" />,
      as: admin,
      apis: [
        mockApi(StorageApi, {
          getOverview: async () => overview(),
          testAdapter: async () => ({
            ok: false,
            message: "The write step failed: AccessDenied",
            steps: [
              { name: "connect", ok: true, durationMs: 1 },
              {
                name: "write",
                ok: false,
                durationMs: 12,
                message: "AccessDenied",
              },
            ],
          }),
        }),
      ],
    });
    const run = await view.findByRole("button", { name: "Run test" });
    await act(async () => run.click());
    expect(await view.findByText("Write a probe file")).toBeTruthy();
    expect(view.getByText("AccessDenied")).toBeTruthy();
    expect(view.getByText("Connect")).toBeTruthy();
  });

  it("shows an info panel instead of a form for the Postgres adapter, and only offers small files", async () => {
    const view = await renderPlugin({
      ui: <AdapterSetup adapterId="postgres" />,
      as: admin,
      apis: [mockApi(StorageApi, { getOverview: async () => overview() })],
    });
    expect(await view.findByText("Nothing to set up")).toBeTruthy();
    // It stores the small files already, so there is nothing left to choose.
    expect(view.getByText("In use for small files")).toBeTruthy();
    expect(view.queryByRole("button", { name: "Use for small files" })).toBeNull();
    expect(
      view.queryByRole("button", { name: "Use for large files" }),
    ).toBeNull();
  });
});
