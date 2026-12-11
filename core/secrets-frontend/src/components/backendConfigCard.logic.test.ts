import { describe, expect, it } from "bun:test";
import type { BackendConfigDto } from "@checkstack/secrets-common";
import { backendEditorSeed, shouldSendConfig } from "./backendConfigCard.logic";

const config: BackendConfigDto = {
  activeBackend: "local",
  writable: true,
  backends: [
    { id: "local", label: "Local encrypted store", writable: true, configured: true },
    {
      id: "external",
      label: "External store",
      writable: false,
      configured: true,
      configSchema: { type: "object", properties: {} },
    },
  ],
  configs: {
    external: { values: { address: "https://x.example" }, storedSecretFields: ["credential"] },
  },
};

describe("backendEditorSeed", () => {
  it("seeds a configurable backend from its stored values and keeps its stored secrets", () => {
    expect(backendEditorSeed({ config, backendId: "external" })).toEqual({
      backend: config.backends[1],
      values: { address: "https://x.example" },
      keepExistingSecretFields: ["credential"],
    });
  });

  it("starts empty for a backend without stored values", () => {
    expect(backendEditorSeed({ config, backendId: "local" })).toMatchObject({
      values: {},
      keepExistingSecretFields: [],
    });
  });
});

describe("shouldSendConfig", () => {
  const external = config.backends[1];
  it("sends the form for a new or edited configurable backend only", () => {
    expect(shouldSendConfig({ backend: external, configured: false, dirty: false })).toBe(true);
    expect(shouldSendConfig({ backend: external, configured: true, dirty: true })).toBe(true);
    expect(shouldSendConfig({ backend: external, configured: true, dirty: false })).toBe(false);
    expect(shouldSendConfig({ backend: config.backends[0], configured: true, dirty: true })).toBe(false);
  });
});
