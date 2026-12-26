/**
 * Extension ids are persisted in user data (dashboard widget layouts, remembered
 * views, tour and tip state), so a refactor of how plugins declare extensions
 * must never change one. This compares every registered id with the committed
 * snapshot. Changing an id on purpose means writing a migration for whatever
 * stores it, then regenerating the fixture:
 * `bun run scripts/lib/frontend-extension-ids.ts`.
 */
import { describe, expect, it } from "bun:test";
import {
  EXTENSION_IDS_FIXTURE,
  snapshotExtensionIds,
} from "./lib/frontend-extension-ids.ts";

describe("frontend extension ids", () => {
  it("match the committed snapshot byte for byte", async () => {
    const expected: unknown = await Bun.file(EXTENSION_IDS_FIXTURE).json();
    expect(await snapshotExtensionIds()).toEqual(expected as never);
  });
});
