import { describe, expect, it } from "bun:test";
import type { BackendConfigDto, SecretsBackendInfo } from "@checkstack/secrets-common";
import {
  backendLabel,
  classifyBackendPosture,
  presentWritability,
  storageStatusLine,
} from "./secretsDisplay.logic";

const LOCAL: SecretsBackendInfo = {
  id: "local",
  label: "Local encrypted store",
  writable: true,
  configured: true,
};

const external = (configured: boolean): SecretsBackendInfo => ({
  id: "external",
  label: "External store",
  writable: false,
  configured,
  configSchema: { type: "object", properties: {} },
});

const baseConfig = (
  overrides: Partial<BackendConfigDto> = {},
): BackendConfigDto => ({
  activeBackend: "local",
  backends: [LOCAL],
  writable: true,
  ...overrides,
});

const externalConfig = (overrides: Partial<BackendConfigDto> = {}) =>
  baseConfig({
    activeBackend: "external",
    backends: [LOCAL, external(true)],
    writable: false,
    ...overrides,
  });

describe("classifyBackendPosture", () => {
  it("is unknown while config is loading", () => {
    expect(classifyBackendPosture(undefined)).toBe("nodata");
  });

  it("is ok for an active local backend", () => {
    expect(classifyBackendPosture(baseConfig())).toBe("up");
  });

  it("is degraded when the active backend's plugin is unavailable", () => {
    expect(classifyBackendPosture(baseConfig({ activeBackend: "external" }))).toBe("degraded");
  });

  it("is degraded when the active backend needs a config that was never saved", () => {
    expect(
      classifyBackendPosture(externalConfig({ backends: [LOCAL, external(false)] })),
    ).toBe("degraded");
  });

  it("is up when the active external backend is configured", () => {
    expect(classifyBackendPosture(externalConfig())).toBe("up");
  });
});

describe("backendLabel", () => {
  it("uses the label the backend registered, falling back to its id", () => {
    expect(backendLabel({ config: externalConfig(), backendId: "external" })).toBe("External store");
    expect(backendLabel({ config: externalConfig(), backendId: "gone" })).toBe("gone");
    expect(backendLabel({ config: undefined, backendId: "local" })).toBe("local");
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

  it("is a loading placeholder without config", () => {
    expect(storageStatusLine({ config: undefined, formatAgo }).state).toBe(
      "loading",
    );
  });

  it("reports a backend with nothing to configure as ready", () => {
    expect(storageStatusLine({ config: baseConfig(), formatAgo })).toEqual({
      status: "up",
      backendLabel: "Local encrypted store",
      state: "ready",
    });
  });

  it("reports a passing check as connected with its age", () => {
    expect(
      storageStatusLine({
        config: externalConfig({ lastCheck: { ok: true, checkedAt } }),
        formatAgo,
      }),
    ).toEqual({
      status: "up",
      backendLabel: "External store",
      state: "connected",
      checked: "checked 2 minutes ago",
    });
  });

  it("reports a failed check as down", () => {
    const line = storageStatusLine({
      config: externalConfig({ lastCheck: { ok: false, checkedAt } }),
      formatAgo,
    });
    expect(line.status).toBe("down");
    expect(line.state).toBe("last check failed");
  });

  it("flags an unconfigured backend and an untested one", () => {
    expect(
      storageStatusLine({
        config: externalConfig({ backends: [LOCAL, external(false)] }),
        formatAgo,
      }).status,
    ).toBe("degraded");
    expect(storageStatusLine({ config: externalConfig(), formatAgo }).state).toBe(
      "not checked yet",
    );
  });
});
