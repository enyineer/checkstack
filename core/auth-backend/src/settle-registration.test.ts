import { describe, expect, it } from "bun:test";
import { registrationSettings } from "@checkstack/auth-common";
import type { ConfigService } from "@checkstack/backend-api";
import { createSettingsService } from "@checkstack/backend-api/host";
import { settleRegistration } from "./settle-registration";

function setup({ stored }: { stored?: boolean } = {}) {
  const rows = new Map<string, unknown>();
  if (stored !== undefined) rows.set(registrationSettings.id, { allowRegistration: stored });
  let writes = 0;
  const config = {
    get: async ({ id }: { id: string }) => rows.get(id),
    set: async ({ id, data }: { id: string; data: unknown }) => {
      writes += 1;
      rows.set(id, data);
    },
  } as unknown as ConfigService;
  return { settings: createSettingsService({ config }), writes: () => writes };
}
const allowed = async ({ settings }: ReturnType<typeof setup>) =>
  (await settings.get(registrationSettings)).allowRegistration;

describe("settleRegistration", () => {
  it("keeps sign-up on for an installation from before 1.0", async () => {
    const s = setup();
    await settleRegistration({ settings: s.settings, hasUsers: async () => true });
    expect(await allowed(s)).toBe(true);
  });

  it("starts a new installation with sign-up off, also after its first users exist", async () => {
    const s = setup();
    await settleRegistration({ settings: s.settings, hasUsers: async () => false });
    await settleRegistration({ settings: s.settings, hasUsers: async () => true });
    expect(await allowed(s)).toBe(false);
  });

  it("never changes a stored choice", async () => {
    for (const stored of [true, false]) {
      const s = setup({ stored });
      await settleRegistration({ settings: s.settings, hasUsers: async () => !stored });
      expect(await allowed(s)).toBe(stored);
      expect(s.writes()).toBe(0);
    }
  });

  it("stores nothing when the users cannot be read", async () => {
    const s = setup();
    await expect(
      settleRegistration({
        settings: s.settings,
        hasUsers: async () => {
          throw new Error("database away");
        },
      }),
    ).rejects.toThrow("database away");
    expect(s.writes()).toBe(0);
  });
});
