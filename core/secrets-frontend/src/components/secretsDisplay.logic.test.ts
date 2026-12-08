import { describe, expect, it } from "bun:test";
import type { BackendConfigDto } from "@checkstack/secrets-common";
import {
  classifyBackendPosture,
  presentWritability,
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
    expect(classifyBackendPosture(undefined)).toBe("unknown");
  });

  it("is ok for an active local backend", () => {
    expect(classifyBackendPosture(baseConfig())).toBe("ok");
  });

  it("is warn when Vault is active but plugin is unavailable", () => {
    expect(
      classifyBackendPosture(
        baseConfig({
          activeBackend: "vault",
          availableBackends: ["local"],
        }),
      ),
    ).toBe("warn");
  });

  it("is warn when Vault is active and available but has no address", () => {
    expect(
      classifyBackendPosture(
        baseConfig({
          activeBackend: "vault",
          availableBackends: ["local", "vault"],
          writable: false,
        }),
      ),
    ).toBe("warn");
  });

  it("is ok when Vault is active, available, and has an address", () => {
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
    ).toBe("ok");
  });
});

describe("presentWritability", () => {
  it("is loading/unknown without config", () => {
    expect(presentWritability(undefined)).toEqual({
      label: "loading",
      tone: "unknown",
    });
  });

  it("is writable for a writable backend", () => {
    expect(presentWritability(baseConfig())).toEqual({
      label: "writable",
      tone: "ok",
    });
  });

  it("is read-through for a non-writable backend", () => {
    expect(presentWritability(baseConfig({ writable: false }))).toEqual({
      label: "read-through",
      tone: "warn",
    });
  });
});
