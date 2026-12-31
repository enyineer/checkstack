import "@checkstack/test-utils-frontend/setup";
import { afterEach, describe, expect, it } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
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
  description: "Keeps files",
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
  displayName: "PostgreSQL",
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
  missing: 0,
  missingObjects: [],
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
  it("says that large files have no place to go, once, and never offers PostgreSQL for them", async () => {
    const view = await render(overview());
    expect(
      await view.findByText("Large files have no place to go"),
    ).toBeTruthy();
    expect(view.getByText("Choose Local folder below.")).toBeTruthy();
    expect(
      view.getByText("PostgreSQL stores small files only (up to 25 MB each)."),
    ).toBeTruthy();
    expect(view.getByLabelText("Where new small files go")).toBeTruthy();
    expect(view.getByText("Can store large files")).toBeTruthy();
    expect(view.container.textContent).not.toMatch(/adapter|size class|multipart|instance/i);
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
            missing: 0,
            missingObjects: [],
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
    // This feature does not say what it still uses, so there is nothing to press.
    expect(view.queryByRole("button", { name: "Clean up unused files" })).toBeNull();
    expect(view.getByText(/its files are never cleaned up/)).toBeTruthy();
  });

  it("warns, naming who cannot see whom, when servers do not share the folder", async () => {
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
            warning: "Mount the same shared folder on every server.",
            pods: [pod("pod-a", ["pod-b"]), pod("pod-b", ["pod-a"])],
          },
        ],
      }),
    );
    expect(
      await view.findByText(
        "2 of 2 servers cannot see the files of the others.",
      ),
    ).toBeTruthy();
    expect(view.container.textContent).toMatch(/This server cannot see pod-b/);
    expect(view.container.textContent).toMatch(/pod-b cannot see pod-a/);
  });

  it("shows success when every server sees the folder", async () => {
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
      await view.findByText("All 2 servers see the same folder."),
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

describe("Settings > Storage: clean-up", () => {
  const cleanUpButton = "Clean up unused files";

  it("is a plain button that asks first", async () => {
    const view = await render(overview());
    const button = await view.findByRole("button", { name: cleanUpButton });
    // Plain look: red is for what always takes something away.
    expect(button.className).not.toMatch(/destructive|status-down|danger/);
    await act(async () => button.click());
    expect(await view.findByText(/no longer uses are deleted/)).toBeTruthy();
    expect(view.calls.some((call) => call.procedure === "runGc")).toBe(false);
  });

  it("is not there when nothing is stored", async () => {
    const empty = overview();
    empty.namespaces = empty.namespaces.map((namespace) => ({
      ...namespace,
      objects: 0,
      bytes: 0,
      byAdapter: [],
    }));
    const view = await render(empty);
    expect(await view.findByText("Script packages")).toBeTruthy();
    expect(view.queryByRole("button", { name: cleanUpButton })).toBeNull();
  });
});

describe("Settings > Storage: one server", () => {
  it("says nothing about a shared folder", async () => {
    const view = await render(
      overview({
        visibility: [
          {
            adapterId: "local",
            sizeClasses: ["large"],
            allVisible: true,
            pods: [
              {
                podId: "a",
                thisPod: true,
                lastSeenAt: new Date(),
                seesPodIds: ["a"],
                missingPodIds: [],
              },
            ],
          },
        ],
      }),
    );
    expect(await view.findByText("Storage options")).toBeTruthy();
    expect(view.queryByText("Shared folder")).toBeNull();
  });
});

describe("Settings > Storage > one option", () => {
  it("says that an unknown address does not exist and leads back", async () => {
    const view = await renderPlugin({
      ui: <AdapterSetup adapterId="nope" />,
      as: admin,
      apis: [mockApi(StorageApi, { getOverview: async () => overview() })],
    });
    expect(await view.findByText(/storage option/i)).toBeTruthy();
    expect(view.getByRole("link", { name: /storage/i })).toBeTruthy();
    expect(view.queryByRole("button", { name: /Save/ })).toBeNull();
  });

  it("asks before the folder changes while files are stored in it", async () => {
    const stored = overview();
    stored.adapters = [
      postgres,
      {
        ...local,
        configured: true,
        config: { directory: "/data/a" },
        configSchema: {
          type: "object",
          properties: { directory: { type: "string", title: "Folder" } },
        },
      },
    ];
    stored.namespaces = stored.namespaces.map((namespace) => ({
      ...namespace,
      byAdapter: [{ adapterId: "local", objects: 2, bytes: 2048 }],
    }));
    const view = await renderPlugin({
      ui: <AdapterSetup adapterId="local" />,
      as: admin,
      apis: [mockApi(StorageApi, { getOverview: async () => stored })],
    });
    const folder = (await view.findByLabelText(/Folder/)) as HTMLInputElement;
    act(() => {
      folder.focus();
      fireEvent.focusIn(folder);
    });
    fireEvent.change(folder, { target: { value: "/data/b" } });
    fireEvent.keyUp(folder);
    const save = await view.findByRole("button", { name: /^Save/ });
    await act(async () => save.click());
    expect(await view.findByText("Save the changes to Local folder?")).toBeTruthy();
    // The question answers with the words of the button that asked it.
    expect(view.getAllByRole("button", { name: "Save changes" }).length).toBeGreaterThan(0);
    expect(view.getByText(/2 files are stored with the current settings/)).toBeTruthy();
    expect(view.calls.some((call) => call.procedure === "saveAdapterConfig")).toBe(false);
  });

  it("tests an option before new files go there, and changes nothing when it fails", async () => {
    const view = await renderPlugin({
      ui: <AdapterSetup adapterId="local" />,
      as: admin,
      apis: [
        mockApi(StorageApi, {
          getOverview: async () => overview(),
          testAdapter: async () => ({
            ok: false,
            message: "Could not write a file: AccessDenied",
            steps: [],
          }),
        }),
      ],
    });
    const use = await view.findByRole("button", { name: "Use for large files" });
    await act(async () => use.click());
    expect(
      await view.findByText("Local folder did not pass its test, so nothing was changed"),
    ).toBeTruthy();
    expect(view.calls.some((call) => call.procedure === "selectAdapter")).toBe(false);
  });

  it("asks on the field for a saved key that a new address needs again", async () => {
    const message = "Enter this again or clear it.";
    const refuse = async () => {
      throw Object.assign(new Error(`Invalid settings: key: ${message}`), {
        data: {
          code: "CONFIG_VALIDATION",
          issues: [{ path: ["key"], message }],
        },
      });
    };
    const view = await renderPlugin({
      ui: <AdapterSetup adapterId="s3" />,
      as: admin,
      apis: [
        mockApi(StorageApi, {
          getOverview: async () =>
            overview({
              adapters: [
                adapter({
                  id: "s3",
                  displayName: "S3",
                  configSchema: {
                    type: "object",
                    properties: {
                      key: {
                        type: "string",
                        title: "Access key",
                        "x-secret": true,
                      },
                    },
                  },
                  storedSecretFields: ["key"],
                }),
              ],
            }),
          testAdapter: refuse,
        }),
      ],
    });
    const run = await view.findByRole("button", { name: "Run test" });
    await act(async () => run.click());
    expect(await view.findByText(message)).toBeTruthy();
    expect(
      view.getByText("Fix the highlighted settings, then test again."),
    ).toBeTruthy();
  });

  it("names the failing step of a connection test and the message it gave", async () => {
    const view = await renderPlugin({
      ui: <AdapterSetup adapterId="local" />,
      as: admin,
      apis: [
        mockApi(StorageApi, {
          getOverview: async () => overview(),
          testAdapter: async () => ({
            ok: false,
            message: "Could not write a file: AccessDenied",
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
    expect(await view.findByText("Write a test file")).toBeTruthy();
    expect(view.getByText("AccessDenied")).toBeTruthy();
    expect(view.getByText("Connect")).toBeTruthy();
  });

  it("shows an info panel instead of a form for PostgreSQL, and only offers small files", async () => {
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
