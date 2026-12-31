import { describe, expect, it } from "bun:test";
import {
  detectDeployment,
  sanitizeArch,
  knownBackendId,
  sanitizeOs,
  sanitizeVersion,
  splitPlugins,
} from "./facts";

describe("detectDeployment", () => {
  it("prefers kubernetes", () => {
    expect(
      detectDeployment({ env: { KUBERNETES_SERVICE_HOST: "10.0.0.1" }, dockerEnvExists: true }),
    ).toBe("kubernetes");
  });
  it("detects docker", () => {
    expect(detectDeployment({ env: {}, dockerEnvExists: true })).toBe("docker");
  });
  it("falls back to other", () => {
    expect(detectDeployment({ env: {}, dockerEnvExists: false })).toBe("other");
  });
});

describe("knownBackendId", () => {
  it("names only the built-in backends", () => {
    expect(knownBackendId({ kind: "queue", id: "bullmq" })).toBe("bullmq");
    expect(knownBackendId({ kind: "cache", id: "redis" })).toBe("redis");
    expect(knownBackendId({ kind: "queue", id: "acme-corp-kafka" })).toBe("other");
    expect(knownBackendId({ kind: "cache", id: "bullmq" })).toBe("other");
  });
});

describe("splitPlugins", () => {
  it("lists first-party names and only counts third-party", () => {
    const result = splitPlugins({
      plugins: [
        { name: "@checkstack/b-backend", firstParty: true },
        { name: "@checkstack/a-backend", firstParty: true },
        { name: "@acme/secret-internal-plugin", firstParty: false },
        { name: "@acme/another", firstParty: false },
      ],
    });
    expect(result).toEqual({
      firstParty: ["@checkstack/a-backend", "@checkstack/b-backend"],
      firstPartyIds: ["a", "b"],
      thirdPartyCount: 2,
    });
  });

  it("derives ids from frontend halves but lists and counts backends only", () => {
    const result = splitPlugins({
      plugins: [
        { name: "@checkstack/a-backend", type: "backend", firstParty: true },
        { name: "@checkstack/a-frontend", type: "frontend", firstParty: true },
        { name: "@checkstack/solo-frontend", type: "frontend", firstParty: true },
        { name: "@acme/ui", type: "frontend", firstParty: false },
        { name: "@acme/api", type: "backend", firstParty: false },
      ],
    });
    expect(result).toEqual({
      firstParty: ["@checkstack/a-backend"],
      firstPartyIds: ["a", "solo"],
      thirdPartyCount: 1,
    });
  });
});

describe("closed runtime values", () => {
  it("keeps known values and hides anything else", () => {
    expect(sanitizeOs({ os: "linux" })).toBe("linux");
    expect(sanitizeOs({ os: "my-laptop" })).toBe("unknown");
    expect(sanitizeArch({ arch: "arm64" })).toBe("arm64");
    expect(sanitizeArch({ arch: "pentium" })).toBe("unknown");
    expect(sanitizeVersion({ version: "1.0.0-rc.1" })).toBe("1.0.0-rc.1");
    expect(sanitizeVersion({ version: "acme build 7" })).toBe("unknown");
  });
});
