import { describe, expect, it } from "bun:test";
import type { BackendConfigDto } from "@checkstack/secrets-common";
import {
  classifyBackendPosture,
  presentWritability,
  storageStatusLine,
} from "./secretsDisplay.logic";

const baseConfig = (
  overrides: Partial<BackendConfigDto> = {},
): BackendConfigDto => ({
  activeBackend: "local",
  availableBackends: ["local"],
  writable: true,
  ...overrides,
});

describe("classifyBackendPosture", () => {
  it("is unknown while config is loading", () => {
    expect(classifyBackendPosture(undefined)).toBe("nodata");
  });

  it("is ok for an active local backend", () => {
    expect(classifyBackendPosture(baseConfig())).toBe("up");
  });

  it("is degraded when Vault is active but plugin is unavailable", () => {
    expect(
      classifyBackendPosture(
        baseConfig({
          activeBackend: "vault",
          availableBackends: ["local"],
        }),
      ),
    ).toBe("degraded");
  });

  it("is degraded when Vault is active and available but has no address", () => {
    expect(
      classifyBackendPosture(
        baseConfig({
          activeBackend: "vault",
          availableBackends: ["local", "vault"],
          writable: false,
        }),
      ),
    ).toBe("degraded");
  });

  it("is up when Vault is active, available, and has an address", () => {
    expect(
      classifyBackendPosture(
        baseConfig({
          activeBackend: "vault",
          availableBackends: ["local", "vault"],
          writable: false,
          vault: {
            address: "https://vault.example.com:8200",
            mount: "secret",
            authMethod: "token",
            hasCredential: true,
          },
        }),
      ),
    ).toBe("up");
  });
});

describe("presentWritability", () => {
  it("is loading/nodata without config", () => {
    expect(presentWritability(undefined)).toEqual({
      label: "loading",
      status: "nodata",
    });
  });

  it("is writable for a writable backend", () => {
    expect(presentWritability(baseConfig())).toEqual({
      label: "writable",
      status: "up",
    });
  });

  it("is read-through for a non-writable backend", () => {
    expect(presentWritability(baseConfig({ writable: false }))).toEqual({
      label: "read-through",
      status: "degraded",
    });
  });
});

describe("storageStatusLine", () => {
  const formatAgo = () => "2 minutes ago";
  const checkedAt = new Date("2026-01-01T00:00:00Z");
  const vaultConfig = (overrides: Partial<BackendConfigDto> = {}) =>
    baseConfig({
      activeBackend: "vault",
      availableBackends: ["local", "vault"],
      vault: {
        address: "https://vault.example.com",
        mount: "secret",
        authMethod: "token",
        hasCredential: true,
      },
      ...overrides,
    });

  it("is a loading placeholder without config", () => {
    expect(storageStatusLine({ config: undefined, formatAgo }).state).toBe(
      "loading",
    );
  });

  it("reports a local store as ready", () => {
    expect(storageStatusLine({ config: baseConfig(), formatAgo })).toEqual({
      status: "up",
      backendLabel: "Local encrypted store",
      state: "ready",
    });
  });

  it("reports a passing check as connected with its age", () => {
    expect(
      storageStatusLine({
        config: vaultConfig({ lastCheck: { ok: true, checkedAt } }),
        formatAgo,
      }),
    ).toEqual({
      status: "up",
      backendLabel: "HashiCorp Vault",
      state: "connected",
      checked: "checked 2 minutes ago",
    });
  });

  it("reports a failed check as down", () => {
    const line = storageStatusLine({
      config: vaultConfig({ lastCheck: { ok: false, checkedAt } }),
      formatAgo,
    });
    expect(line.status).toBe("down");
    expect(line.state).toBe("last check failed");
  });

  it("flags an unconfigured vault and an untested one", () => {
    expect(
      storageStatusLine({
        config: baseConfig({
          activeBackend: "vault",
          availableBackends: ["local", "vault"],
        }),
        formatAgo,
      }).status,
    ).toBe("degraded");
    expect(storageStatusLine({ config: vaultConfig(), formatAgo }).state).toBe(
      "not checked yet",
    );
  });
});
