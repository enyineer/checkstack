import { describe, expect, it } from "bun:test";
import {
  STORAGE_POSTGRES_MAX_OBJECT_BYTES,
  StorageAdapterIdSchema,
  StorageNamespaceIdSchema,
  Sha256Schema,
  storageAccess,
  storageContract,
  storageSettingsPage,
} from "./index";

type Meta = { access: unknown[]; instanceAccess?: unknown };
const metaOf = (name: keyof typeof storageContract) =>
  (storageContract[name] as unknown as { "~orpc": { meta: Meta } })["~orpc"]
    .meta;

describe("storage contract", () => {
  it("keeps reads on the read rule and every change on manage", () => {
    expect(metaOf("getOverview").access).toEqual([storageAccess.read]);
    for (const name of [
      "saveAdapterConfig",
      "testAdapter",
      "selectAdapter",
      "startMove",
      "runGc",
    ] as const) {
      expect(metaOf(name).access).toEqual([storageAccess.manage]);
    }
  });

  it("is global-only: no procedure is team scoped", () => {
    for (const name of Object.keys(
      storageContract,
    ) as (keyof typeof storageContract)[]) {
      expect(metaOf(name).instanceAccess).toBeUndefined();
    }
  });

  it("gates the settings page on the manage rule", () => {
    const section = storageSettingsPage.sections[0];
    expect(section?.gate).toEqual({ anyRule: [storageAccess.manage] });
  });

  it("validates namespace ids and SHA-256 values", () => {
    expect(StorageNamespaceIdSchema.safeParse("script-packages").success).toBe(
      true,
    );
    expect(StorageNamespaceIdSchema.safeParse("Script_Packages").success).toBe(
      false,
    );
    expect(StorageNamespaceIdSchema.safeParse("../etc").success).toBe(false);
    expect(Sha256Schema.safeParse("a".repeat(64)).success).toBe(true);
    expect(Sha256Schema.safeParse("A".repeat(64)).success).toBe(false);
  });

  it("caps the Postgres adapter at 25 MB", () => {
    expect(STORAGE_POSTGRES_MAX_OBJECT_BYTES).toBe(25 * 1024 * 1024);
  });

  it("only accepts plugin-qualified adapter ids", () => {
    expect(StorageAdapterIdSchema.safeParse("storage-s3.s3").success).toBe(
      true,
    );
    expect(StorageAdapterIdSchema.safeParse("s3").success).toBe(false);
    expect(StorageAdapterIdSchema.safeParse(".s3").success).toBe(false);
  });
});

describe("humanizeNamespaceId", () => {
  it("turns a namespace id into a readable title", async () => {
    const { humanizeNamespaceId } = await import("./schemas");
    expect(humanizeNamespaceId({ id: "script-packages" })).toBe("Script packages");
    expect(humanizeNamespaceId({ id: "voice-speech" })).toBe("Voice speech");
    expect(humanizeNamespaceId({ id: "things" })).toBe("Things");
  });
});
