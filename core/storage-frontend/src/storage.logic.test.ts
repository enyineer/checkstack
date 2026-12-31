import { describe, expect, it } from "bun:test";
import type {
  AdapterInfo,
  PodVisibility,
  StorageOverview,
} from "@checkstack/storage-common";
import {
  adaptersForClass,
  anyMoveRunning,
  cleanUpResult,
  filesStoredOn,
  movePending,
  moveProgressPercent,
  movesStoredFiles,
  placeNotice,
  probeToTestResult,
  sharedFolders,
  storageOptionName,
  storedObjects,
  visibilitySummary,
} from "./storage.logic";

const adapter = (
  overrides: Partial<AdapterInfo> & { id: string },
): AdapterInfo => ({
  displayName: overrides.id,
  description: "",
  sizeClasses: ["small", "large"],
  capabilities: {
    maxObjectBytes: null,
    supportsMultipart: false,
    sharedAcrossPods: "yes",
    defaultFor: [],
  },
  requirements: [],
  pros: [],
  cons: [],
  storedSecretFields: [],
  configSchema: {},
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
const s3 = adapter({ id: "s3" });

const emptyMove = (sizeClass: "small" | "large") => ({
  sizeClass,
  status: "idle" as const,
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

const overview = (): StorageOverview => ({
  classes: [
    {
      sizeClass: "small",
      adapterId: "postgres",
      isDefault: true,
      state: "ready",
    },
    { sizeClass: "large", adapterId: "s3", isDefault: false, state: "ready" },
  ],
  adapters: [postgres, s3],
  namespaces: [
    {
      id: "models",
      title: "Models",
      sizeClass: "large",
      description: "Models",
      activeAdapterId: "s3",
      objects: 5,
      bytes: 500,
      byAdapter: [
        { adapterId: "s3", objects: 2, bytes: 200 },
        { adapterId: "local", objects: 3, bytes: 300 },
      ],
      gc: {
        lastRunAt: null,
        lastDeleted: 0,
        lastBytesReclaimed: 0,
        totalBytesReclaimed: 0,
      },
      gcAvailable: true,
    },
  ],
  moves: [emptyMove("small"), emptyMove("large")],
  visibility: [],
});

describe("adaptersForClass", () => {
  it("never offers PostgreSQL for large files and says why", () => {
    const { selectable, excluded } = adaptersForClass({
      adapters: [postgres, s3],
      sizeClass: "large",
    });
    expect(selectable.map((a) => a.id)).toEqual(["s3"]);
    expect(excluded[0]?.reason).toBe(
      "PostgreSQL stores small files only (up to 25 MB each).",
    );
  });

  it("offers every adapter for small files", () => {
    const { selectable } = adaptersForClass({
      adapters: [postgres, s3],
      sizeClass: "small",
    });
    expect(selectable.map((a) => a.id)).toEqual(["postgres", "s3"]);
  });
});

describe("movePending", () => {
  it("counts files that are not on the chosen adapter", () => {
    expect(movePending({ overview: overview(), sizeClass: "large" })).toEqual({
      objects: 3,
      bytes: 300,
    });
    expect(movePending({ overview: overview(), sizeClass: "small" })).toEqual({
      objects: 0,
      bytes: 0,
    });
  });

  it("is zero when the class has no adapter", () => {
    const o = overview();
    o.classes = [
      {
        sizeClass: "large",
        adapterId: null,
        isDefault: false,
        state: "unconfigured",
      },
    ];
    expect(movePending({ overview: o, sizeClass: "large" }).objects).toBe(0);
  });

  it("counts stored files per class", () => {
    expect(storedObjects({ overview: overview(), sizeClass: "large" })).toBe(5);
  });
});

describe("move progress", () => {
  it("is a whole percent and 100 once completed", () => {
    expect(
      moveProgressPercent({
        move: { ...emptyMove("large"), status: "running", total: 3, moved: 1 },
      }),
    ).toBe(33);
    expect(
      moveProgressPercent({
        move: { ...emptyMove("large"), status: "running", total: 0 },
      }),
    ).toBe(0);
    expect(
      moveProgressPercent({
        move: {
          ...emptyMove("large"),
          status: "completed",
          total: 3,
          moved: 3,
        },
      }),
    ).toBe(100);
  });

  it("detects a running move so the page can poll", () => {
    const o = overview();
    expect(anyMoveRunning({ overview: o })).toBe(false);
    o.moves = [{ ...emptyMove("large"), status: "running" }];
    expect(anyMoveRunning({ overview: o })).toBe(true);
    expect(anyMoveRunning({ overview: undefined })).toBe(false);
  });
});

describe("visibilitySummary", () => {
  const pod = (podId: string, missing: string[]) => ({
    podId,
    thisPod: podId === "a",
    lastSeenAt: new Date(),
    seesPodIds: [],
    missingPodIds: missing,
  });
  const base: PodVisibility = {
    adapterId: "local",
    sizeClasses: ["large"],
    pods: [],
    allVisible: true,
  };

  it("is ok when every server sees the others", () => {
    const summary = visibilitySummary({
      visibility: { ...base, pods: [pod("a", []), pod("b", [])] },
    });
    expect(summary).toMatchObject({
      tone: "ok",
      headline: "All 2 servers see the same folder.",
    });
  });

  it("warns and lists who misses whom", () => {
    const summary = visibilitySummary({
      visibility: {
        ...base,
        allVisible: false,
        pods: [pod("a", ["b"]), pod("b", ["a"])],
      },
    });
    expect(summary.tone).toBe("warning");
    expect(summary.blind).toHaveLength(2);
    expect(summary.headline).toContain("2 of 2");
  });

  it("has nothing to say about a folder that only one server uses", () => {
    expect(sharedFolders({ visibility: [base] })).toEqual([]);
    expect(
      sharedFolders({ visibility: [{ ...base, pods: [pod("a", [])] }] }),
    ).toEqual([]);
    const two = { ...base, pods: [pod("a", []), pod("b", [])] };
    expect(sharedFolders({ visibility: [two] })).toEqual([two]);
  });
});

describe("probeToTestResult", () => {
  it("names the failing step in the details", () => {
    const result = probeToTestResult({
      result: {
        ok: false,
        durationMs: 12,
        message: "Could not write a file: AccessDenied",
        steps: [
          { name: "connect", ok: true, durationMs: 1 },
          { name: "write", ok: false, durationMs: 5, message: "AccessDenied" },
        ],
      },
    });
    expect(result).toMatchObject({
      ok: false,
      durationMs: 12,
      details: "Write a test file: AccessDenied",
    });
  });
});

describe("settings helpers", () => {
  const schema = {
    properties: {
      bucket: { type: "string" },
      secretAccessKey: { type: "string", "x-secret": true },
    },
  };

  it("finds the credential fields and keeps them when the adapter is configured", async () => {
    const { secretFieldKeys, keptSecretKeys, hasSettings } =
      await import("./storage.logic");
    expect(secretFieldKeys({ schema })).toEqual(["secretAccessKey"]);
    expect(
      keptSecretKeys({ storedSecretFields: ["secretAccessKey"] }),
    ).toEqual(["secretAccessKey"]);
    // An optional secret that was never saved is not "stored".
    expect(keptSecretKeys({ storedSecretFields: [] })).toEqual([]);
    expect(hasSettings({ schema })).toBe(true);
    expect(hasSettings({ schema: { type: "object", properties: {} } })).toBe(
      false,
    );
  });

  it("treats blank and missing as the same when checking for edits", async () => {
    const { settingsDirty } = await import("./storage.logic");
    expect(settingsDirty({ initial: { a: "" }, value: {} })).toBe(false);
    expect(settingsDirty({ initial: { a: "x" }, value: { a: "y" } })).toBe(
      true,
    );
  });
});

describe("placeNotice", () => {
  it("says only the next step and names every option that can store large files", () => {
    expect(
      placeNotice({
        selection: {
          sizeClass: "large",
          adapterId: null,
          isDefault: false,
          state: "unconfigured",
          message: "Large files have no place to go. (server text)",
        },
        adapters: [
          postgres,
          adapter({ id: "local", displayName: "Local folder" }),
          adapter({ id: "s3", displayName: "S3-compatible storage" }),
        ],
      }),
    ).toEqual({
      title: "Large files have no place to go",
      nextStep: "Choose Local folder or S3-compatible storage below.",
    });
  });

  it("says that stored files cannot be read while the plugin is gone, without its id", () => {
    const notice = placeNotice({
      selection: {
        sizeClass: "large",
        adapterId: "storage-s3.s3",
        isDefault: false,
        state: "missing-adapter",
      },
      adapters: [postgres],
    });
    expect(notice?.nextStep).toContain("cannot be read until it is back");
    expect(JSON.stringify(notice)).not.toContain("storage-s3.s3");
  });

  it("is silent when files can be stored", () => {
    expect(
      placeNotice({
        selection: {
          sizeClass: "small",
          adapterId: "postgres",
          isDefault: true,
          state: "ready",
        },
        adapters: [postgres],
      }),
    ).toBeUndefined();
  });
});

describe("files that are already stored", () => {
  const schema = {
    properties: { bucket: { type: "string" }, key: { type: "string", "x-secret": true } },
  };

  it("counts what sits on one option", () => {
    expect(filesStoredOn({ overview: overview(), adapterId: "local" })).toBe(3);
    expect(filesStoredOn({ overview: overview(), adapterId: "other" })).toBe(0);
  });

  it("asks before the place of stored files changes, not for a new key or an unused option", () => {
    const initial = { bucket: "a", key: "" };
    const ask = (value: Record<string, unknown>, storedFiles: number) =>
      movesStoredFiles({ schema, initial, value, storedFiles });
    expect(ask({ bucket: "b", key: "" }, 3)).toBe(true);
    expect(ask({ bucket: "a", key: "new" }, 3)).toBe(false);
    expect(ask({ bucket: "b", key: "" }, 0)).toBe(false);
  });

  it("never shows the id of an option that is gone", () => {
    expect(storageOptionName({ adapters: [s3], id: "storage-old.old" })).toBe(
      "A storage option that is not installed",
    );
  });
});

describe("cleanUpResult", () => {
  const entry = {
    namespace: "models",
    ran: true,
    candidates: 0,
    deleted: 0,
    keptWithinGrace: 0,
    bytesReclaimed: 0,
  };
  it("says what was deleted, what stays and why nothing happened", () => {
    expect(cleanUpResult({ results: [{ ...entry, deleted: 2, bytesReclaimed: 2048 }] })).toBe(
      "2 unused files deleted (2 KB).",
    );
    expect(cleanUpResult({ results: [{ ...entry, keptWithinGrace: 1 }] })).toBe(
      "There was nothing to clean up. 1 unused file is too new and stays for now.",
    );
    expect(
      cleanUpResult({ results: [{ ...entry, ran: false, reason: "A clean-up is already running." }] }),
    ).toBe("A clean-up is already running.");
  });
});
