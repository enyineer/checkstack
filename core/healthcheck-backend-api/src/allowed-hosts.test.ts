import { describe, expect, it } from "bun:test";
import { configNumber, configString, isDestinationSchema } from "@checkstack/common";
import { z } from "zod";
import {
  allowedHostsConfig,
  allowedHostsOf,
  assertAllowedDestinations,
  assertAllowedHost,
} from "./allowed-hosts";

const allowed = (address: string, ...allowedHosts: string[]): boolean => {
  try {
    assertAllowedHost({ allowedHosts, address });
    return true;
  } catch {
    return false;
  }
};

describe("assertAllowedHost", () => {
  it("restricts nothing without a list", () => {
    expect(allowed("anything at all")).toBe(true);
    expect(allowedHostsOf({ config: { allowedHosts: [] } })).toBeUndefined();
    expect(allowedHostsOf({ config: {} })).toBeUndefined();
  });

  it("reads the host of a URL, a bare host and a host with a port", () => {
    for (const address of [
      "https://api.example.com/health?x=1",
      "https://API.example.com.:8443/",
      "https://user:pw@api.example.com/",
      "redis://api.example.com:6379",
      "api.example.com",
      " api.example.com:5432 ",
    ]) {
      expect(allowed(address, "api.example.com")).toBe(true);
    }
    expect(allowed("fd00::1", "fd00::1")).toBe(true);
    expect(allowed("http://[fd00::1]:80/", "fd00::1")).toBe(true);
  });

  it("matches a wildcard on whole labels, and not the domain itself", () => {
    expect(allowed("https://a.b.example.com", "*.example.com")).toBe(true);
    expect(allowed("https://example.com", "*.example.com")).toBe(false);
    expect(allowed("https://notexample.com", "*.example.com")).toBe(false);
  });

  it("refuses other hosts and text it cannot read a host from", () => {
    for (const address of [
      "https://other.example",
      "https://api.example.com@other.example/",
      "https://other.example/#api.example.com",
      "https://api.example.com.other.example",
      "{{ environment.host }}",
      "/health",
      "other.example api.example.com",
      "other.example#api.example.com",
    ]) {
      expect(allowed(address, "api.example.com")).toBe(false);
    }
  });
});

describe("allowedHostsConfig", () => {
  const schema = z.object({
    host: configString({ "x-destination": true }),
    port: configNumber({ "x-destination": true }),
    label: configString({}),
    relays: z.array(z.object({ url: configString({ "x-destination": true }) })).optional(),
    ...allowedHostsConfig,
  });

  it("accepts hosts and wildcards only, and may be left out", () => {
    const parse = (hosts: string[]) =>
      schema.shape.allowedHosts.safeParse(hosts).success;
    expect(parse(["db.example.com", "*.example.com", "10.0.0.5", "fd00::1"])).toBe(true);
    for (const bad of ["", "*", "https://a.b", "a b", "a.*.b"]) expect(parse([bad])).toBe(false);
    expect(schema.shape.allowedHosts.safeParse(undefined).success).toBe(true);
  });

  it("is itself a destination, so changing it needs the credentials", () => {
    expect(isDestinationSchema(schema.shape.allowedHosts)).toBe(true);
  });

  it("checks every text destination field, nested ones too, and nothing else", () => {
    const allowedHosts = ["db.example.com"];
    const config = { host: "db.example.com", port: 1, label: "x y", allowedHosts };
    const check = (value: unknown) => () =>
      assertAllowedDestinations({ allowedHosts, schema, config: value });
    expect(check(config)).not.toThrow();
    expect(check({ ...config, host: "" })).not.toThrow();
    expect(check({ ...config, host: "evil.example" })).toThrow('"evil.example"');
    expect(check({ ...config, relays: [{ url: "https://evil.example" }] })).toThrow("evil.example");
  });
});
