import { describe, expect, it } from "bun:test";
import {
  configNumber,
  configString,
  isDestinationSchema,
  secret,
  SECRET_CLEAR_SENTINEL,
  withConfigMeta,
} from "@checkstack/common";
import { z } from "zod";
import {
  allowedHostsConfig,
  allowedHostsOf,
  assertAllowedDestinations,
  assertAllowedHost,
  findMissingAllowedHosts,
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

describe("findMissingAllowedHosts", () => {
  const strategySchema = z.object({
    host: configString({ "x-templatable": true, "x-destination": true }).optional(),
    password: secret({ id: "password" }).optional(),
    ...allowedHostsConfig,
  });
  const collectorSchema = z.object({
    steps: z
      .array(
        z.discriminatedUnion("type", [
          z.object({ type: z.literal("goto"), url: z.string() }),
          z.object({ type: z.literal("fill"), value: z.string() }),
        ]),
      )
      .optional(),
    secretEnv: withConfigMeta({
      schema: z.record(z.string(), z.string()),
      meta: { "x-secret-env": true },
    }).optional(),
  });
  const refused = (
    config: z.input<typeof strategySchema>,
    collector: z.input<typeof collectorSchema> = {},
  ): boolean =>
    findMissingAllowedHosts({
      strategy: { schema: strategySchema, config },
      collectors: [{ schema: collectorSchema, config: collector }],
    }) !== undefined;

  it("asks for the list when a credential meets a templated host", () => {
    const password = "s3cret";
    expect(refused({ host: "{{ environment.host }}", password })).toBe(true);
    expect(refused({ host: "{{ environment.host }}", password, allowedHosts: [] })).toBe(true);
    expect(
      refused({ host: "{{ environment.host }}", password, allowedHosts: ["*.example.com"] }),
    ).toBe(false);
  });

  it("asks for nothing without a credential or without a template", () => {
    expect(refused({ host: "{{ environment.host }}" })).toBe(false);
    expect(refused({ host: "{{ environment.host }}", password: "" })).toBe(false);
    expect(refused({ host: "{{ environment.host }}", password: SECRET_CLEAR_SENTINEL })).toBe(false);
    expect(refused({ host: "db.example.com", password: "s3cret" })).toBe(false);
  });

  it("sees the URL of a step, and secrets mapped for the steps", () => {
    const steps = [{ type: "goto" as const, url: "{{ system.metadata.url }}/login" }];
    const secretEnv = { PASSWORD: "${{ secrets.login }}" };
    expect(refused({}, { steps, secretEnv })).toBe(true);
    expect(refused({ password: "s3cret" }, { steps })).toBe(true);
    expect(refused({}, { steps, secretEnv: {} })).toBe(false);
    expect(
      refused({}, { secretEnv, steps: [{ type: "fill", value: "{{ environment.user }}" }] }),
    ).toBe(false);
  });

  it("looks only at templates that can change the host", () => {
    const templated = (url: string) =>
      refused({ password: "s3cret" }, { steps: [{ type: "goto", url }] });
    for (const url of [
      "https://{{ environment.host }}/x",
      "https://api.example.com{{ environment.suffix }}/x",
      "https://api.example.com:{{ environment.port }}/x",
      "{{ environment.scheme }}://api.example.com/x",
      "${{ env.BASE }}{{ environment.path }}",
      "https://${{ environment.host }}/x",
      "https://${{ system.metadata.host }}/x",
      "https://${{ env.A || environment.host }}/x",
      "https://${{ steps.login }}/x",
    ]) {
      expect([url, templated(url)]).toEqual([url, true]);
    }
    for (const url of [
      "https://api.example.com/{{ environment.path }}",
      "https://api.example.com?x={{ environment.id }}",
      "${{ env.BASE_URL }}/login",
      "https://${{env.HOST}}/{{ environment.path }}",
      "https://${{ steps.login.host }}/x",
      "https://${{ secrets.api-host }}/x",
    ]) {
      expect([url, templated(url)]).toEqual([url, false]);
    }
  });

  it("asks nothing of a check type that has no such setting", () => {
    const schema = strategySchema.omit({ allowedHosts: true });
    expect(
      findMissingAllowedHosts({
        strategy: { schema, config: { host: "{{ environment.host }}", password: "x" } },
        collectors: [],
      }),
    ).toBeUndefined();
  });
});
