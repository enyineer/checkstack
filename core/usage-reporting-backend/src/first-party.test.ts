import { describe, expect, it } from "bun:test";
import {
  createFirstPartyMatcher,
  leadingSegment,
  pluginIdFromPackageName,
} from "./first-party";

describe("pluginIdFromPackageName", () => {
  it("maps first-party package names to ids", () => {
    expect(pluginIdFromPackageName({ name: "@checkstack/catalog-backend" })).toBe("catalog");
    expect(pluginIdFromPackageName({ name: "@checkstack/healthcheck-http-frontend" })).toBe("healthcheck-http");
  });
  it("ignores other scopes", () => {
    expect(pluginIdFromPackageName({ name: "@acme/catalog-backend" })).toBeUndefined();
    expect(pluginIdFromPackageName({ name: "acme-plugin" })).toBeUndefined();
  });
});

describe("createFirstPartyMatcher", () => {
  const matcher = createFirstPartyMatcher({
    pluginIds: ["catalog", "healthcheck-http", "status-page"],
  });
  it("matches first-party ids and tolerates hyphen differences", () => {
    expect(matcher.isFirstPartyPluginId("catalog")).toBe(true);
    expect(matcher.isFirstPartyPluginId("statuspage")).toBe(true);
    expect(matcher.isFirstPartyPluginId("acme-billing")).toBe(false);
    expect(matcher.isFirstPartyPluginId(undefined)).toBe(false);
    expect(matcher.isFirstPartyPluginId("")).toBe(false);
  });
  it("checks the leading segment of scoped names", () => {
    expect(matcher.isFirstPartyScoped("healthcheck-http.http")).toBe(true);
    expect(matcher.isFirstPartyScoped("catalog_listSystems")).toBe(true);
    expect(matcher.isFirstPartyScoped("acme.secret_tool")).toBe(false);
    expect(matcher.isFirstPartyScoped("acme_catalog")).toBe(false);
  });
  it("splits at the first separator", () => {
    expect(leadingSegment({ value: "script-packages_addPackage" })).toBe("script-packages");
    expect(leadingSegment({ value: "plain" })).toBe("plain");
  });
});
