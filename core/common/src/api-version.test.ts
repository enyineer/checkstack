import { testPluginMetadata } from "@checkstack/common";
import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { oc } from "@orpc/contract";
import {
  DEFAULT_API_VERSION,
  apiRouterKey,
  buildVersionedApiPath,
  clientDefinitionVersion,
  getDeclaredClientApiVersion,
  parseApiRouterKey,
  parseApiVersionSegment,
  resolveApiVersion,
  splitVersionedApiPath,
  stripApiVersionFromPath,
  versionApiUrl,
} from "./api-version";
import { createClientDefinition } from "./client-definition";

describe("api version helpers", () => {
  test("defaults to v1", () => {
    expect(DEFAULT_API_VERSION).toBe(1);
    expect(resolveApiVersion({ metadata: {} })).toBe(1);
    expect(resolveApiVersion({ metadata: { apiVersion: 3 } })).toBe(3);
    expect(() => resolveApiVersion({ metadata: { apiVersion: 0 } })).toThrow();
    expect(() => resolveApiVersion({ metadata: { apiVersion: 1.5 } })).toThrow();
  });

  test("parses version segments", () => {
    expect(parseApiVersionSegment("v1")).toBe(1);
    expect(parseApiVersionSegment("v12")).toBe(12);
    expect(parseApiVersionSegment("v0")).toBeUndefined();
    expect(parseApiVersionSegment("v01")).toBeUndefined();
    expect(parseApiVersionSegment("version")).toBeUndefined();
    expect(parseApiVersionSegment("listSystems")).toBeUndefined();
  });

  test("builds the versioned base path", () => {
    expect(
      buildVersionedApiPath({ prefix: "/api", pluginId: "catalog", version: 2 }),
    ).toBe("/api/catalog/v2");
    expect(
      buildVersionedApiPath({ prefix: "/rest", pluginId: "catalog", version: 1 }),
    ).toBe("/rest/catalog/v1");
  });

  test("router keys round-trip, v1 keeps the bare plugin id", () => {
    expect(apiRouterKey({ pluginId: "catalog", version: 1 })).toBe("catalog");
    expect(apiRouterKey({ pluginId: "catalog", version: 2 })).toBe("catalog@v2");
    expect(parseApiRouterKey({ key: "catalog" })).toEqual({ pluginId: "catalog", version: 1 });
    expect(parseApiRouterKey({ key: "catalog@v2" })).toEqual({ pluginId: "catalog", version: 2 });
  });

  test("splits versioned and unversioned request paths", () => {
    expect(
      splitVersionedApiPath({ pathname: "/api/catalog/v2/listSystems", prefix: "/api" }),
    ).toEqual({ pluginId: "catalog", version: 2, versioned: true, rest: "/listSystems" });
    expect(
      splitVersionedApiPath({ pathname: "/api/catalog/listSystems", prefix: "/api" }),
    ).toEqual({ pluginId: "catalog", version: 1, versioned: false, rest: "/listSystems" });
    expect(
      splitVersionedApiPath({ pathname: "/rest/auth/callback/github", prefix: "/rest" }),
    ).toEqual({ pluginId: "auth", version: 1, versioned: false, rest: "/callback/github" });
    expect(splitVersionedApiPath({ pathname: "/other", prefix: "/api" })).toBeUndefined();
  });

  test("strips the version from allow-list paths", () => {
    expect(stripApiVersionFromPath({ pathname: "/api/x/v1/proc" })).toBe("/api/x/proc");
    expect(stripApiVersionFromPath({ pathname: "/rest/x/v3/proc" })).toBe("/rest/x/proc");
    expect(stripApiVersionFromPath({ pathname: "/api/x/proc" })).toBe("/api/x/proc");
    expect(stripApiVersionFromPath({ pathname: "/api/config" })).toBe("/api/config");
  });
});

describe("client path building", () => {
  const contract = { ping: oc.output(z.string()) };

  test("a client definition carries the declared plugin version", () => {
    const def = createClientDefinition({ plugin: testPluginMetadata({ pluginId: "pathtest", apiVersion: 2 }), contract });
    expect(def.version).toBe(2);
    expect(clientDefinitionVersion({ def })).toBe(2);
    expect(getDeclaredClientApiVersion({ pluginId: "pathtest" })).toBe(2);
  });

  test("an explicit version overrides the metadata version", () => {
    const def = createClientDefinition({ plugin: testPluginMetadata({ pluginId: "pathtest2" }), contract, version: 3 });
    expect(def.version).toBe(3);
  });

  test("a definition without a declared version is v1", () => {
    const def = createClientDefinition({ plugin: testPluginMetadata({ pluginId: "pathtest3" }), contract });
    expect(def.version).toBe(1);
    expect(clientDefinitionVersion({ def: {} })).toBe(1);
  });

  test("the frontend root client URL is rewritten to the declared version", () => {
    createClientDefinition({ plugin: testPluginMetadata({ pluginId: "pathtest4", apiVersion: 2 }), contract });
    const rewritten = versionApiUrl({
      url: new URL("http://host/api/pathtest4/ping"),
      apiBasePath: "/api",
    });
    expect(rewritten.pathname).toBe("/api/pathtest4/v2/ping");
    // Already versioned, or not under the API base: untouched.
    const already = new URL("http://host/api/pathtest4/v1/ping");
    expect(versionApiUrl({ url: already, apiBasePath: "/api" })).toBe(already);
    const other = new URL("http://host/elsewhere/pathtest4/ping");
    expect(versionApiUrl({ url: other, apiBasePath: "/api" })).toBe(other);
    // An undeclared plugin defaults to v1.
    expect(
      versionApiUrl({
        url: new URL("http://host/api/undeclared-plugin/ping"),
        apiBasePath: "/api",
      }).pathname,
    ).toBe("/api/undeclared-plugin/v1/ping");
  });
});
