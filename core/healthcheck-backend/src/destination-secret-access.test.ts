import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { ORPCError } from "@orpc/server";
import { type AuthUser } from "@checkstack/backend-api";
import {
  SECRET_CLEAR_SENTINEL,
  configNumber,
  secret,
  configString,
} from "@checkstack/common";
import type { CollectorConfigEntry } from "@checkstack/healthcheck-common";
import {
  assertDestinationSecretsAllowed,
  resolveDestinationSecretAccess,
} from "./destination-secret-access";
import { healthcheckSecretMarker } from "./config-secrets";

/**
 * Behavioral drift guard for the handler-enforced "re-enter the secret when
 * changing the destination" rule on updateConfiguration: a caller without
 * global configuration manage / `secrets.secret-reference.operate` (and not a
 * service) may not change an `x-destination` field while a stored `x-secret`
 * value is silently kept, because the platform would then send that stored
 * credential to the new destination.
 */

const GLOBAL_MANAGE = "healthcheck.healthcheck.manage";
const SECRET_USE = "secrets.secret-reference.operate";

const user = (accessRules: string[]): AuthUser => ({
  type: "user",
  id: "u1",
  accessRules,
});
const teamOnly = user(["healthcheck.healthcheck.read"]);
const service: AuthUser = { type: "service", pluginId: "gitops" };

const strategySchema = z.object({
  host: configString({ "x-templatable": true, "x-destination": true }),
  port: configNumber({ "x-destination": true }).int().default(22),
  username: configString({}),
  timeout: z.number().default(5000),
  password: secret({ id: "password" }).optional(),
  proxyUrl: configString({ "x-destination": true }).optional(),
  proxyPassword: secret({ id: "proxyPassword" }).optional(),
});

const collectorSchema = z.object({
  url: configString({ "x-destination": true }),
  method: z.string().default("GET"),
});

const getStrategySchema = (strategyId: string) =>
  strategyId === "test.db" ? strategySchema : undefined;

const getCollectorSchema = (collectorId: string) =>
  collectorId === "http.request" ? collectorSchema : undefined;

const MARKER = healthcheckSecretMarker("password");

const stored = {
  strategyId: "test.db",
  config: {
    host: "db.internal",
    port: 22,
    username: "probe",
    timeout: 5000,
    password: MARKER,
  },
  collectors: [
    {
      id: "e1",
      collectorId: "http.request",
      config: { url: "https://api.internal/health", method: "GET" },
    },
  ] satisfies CollectorConfigEntry[],
};

/** Redacted round-trip of the stored config: the secret field is absent. */
const redacted = () => {
  const { password: _password, ...rest } = stored.config;
  return rest;
};

const resolve = ({
  caller,
  incomingConfig,
  incomingCollectors,
}: {
  caller: AuthUser | undefined;
  incomingConfig?: Record<string, unknown>;
  incomingCollectors?: CollectorConfigEntry[];
}) =>
  resolveDestinationSecretAccess({
    user: caller,
    stored,
    incoming: { config: incomingConfig, collectors: incomingCollectors },
    getStrategySchema,
    getCollectorSchema,
  });

describe("what counts as a new use of a stored secret", () => {
  const verdictOf = ({
    config = stored.config,
    collectors = stored.collectors,
    incoming,
  }: {
    config?: Record<string, unknown>;
    collectors?: CollectorConfigEntry[];
    incoming: Partial<{
      strategyId: string;
      config: Record<string, unknown>;
      collectors: CollectorConfigEntry[];
    }>;
  }) =>
    resolveDestinationSecretAccess({
      user: teamOnly,
      stored: { strategyId: "test.db", config, collectors },
      incoming,
      getStrategySchema: (id) =>
        id === "test.db"
          ? strategySchema
          : id === "test.other"
            ? otherStrategySchema
            : undefined,
      getCollectorSchema: (id) =>
        id === "test.script" ? scriptSchema : getCollectorSchema(id),
    });
  const otherStrategySchema = z.object({
    host: configString({ "x-destination": true }),
    password: secret({ id: "password" }).optional(),
  });
  const scriptSchema = z.object({
    script: z.string(),
    timeout: z.number().optional(),
    secretEnv: z.record(z.string(), z.string()).optional(),
  });
  const REF = "${{ secrets.PROD }}";

  test("an unchanged templated address or an explicit default is no change", () => {
    const templated = { ...stored.config, host: "{{ environment.host }}" };
    const { port: _port, ...withoutPort } = templated;
    expect(
      verdictOf({ config: withoutPort, incoming: { config: templated } }).allowed,
    ).toBe(true);
    expect(
      verdictOf({
        config: templated,
        incoming: { config: { ...templated, host: "{{ environment.other }}" } },
      }).allowed,
    ).toBe(false);
  });

  test("an omitted strategy config keeps its secrets", () => {
    const verdict = verdictOf({
      incoming: {
        collectors: [
          { id: "e1", collectorId: "http.request", config: { url: "https://other.example" } },
        ],
      },
    });
    expect(verdict).toMatchObject({
      allowed: false,
      secretFields: ["config.password"],
      destinationFields: ["collectors[e1].url"],
    });
  });

  test("a new collector's address counts as changed, an exact copy does not", () => {
    const added = (url: string) => ({
      collectors: [
        ...stored.collectors,
        { id: "e2", collectorId: "http.request", config: { url, method: "GET" } },
      ],
    });
    expect(verdictOf({ incoming: added("https://other.example") }).allowed).toBe(false);
    expect(
      verdictOf({ incoming: added("https://api.internal/health") }).allowed,
    ).toBe(true);
  });

  test("a scope without its plugin is skipped", () => {
    expect(
      verdictOf({
        incoming: {
          collectors: [{ id: "e9", collectorId: "gone", config: { url: "https://x" } }],
        },
      }).allowed,
    ).toBe(true);
  });

  test("without a stored secret nothing is refused", () => {
    const { password: _password, ...noSecret } = stored.config;
    expect(
      verdictOf({
        config: noSecret,
        incoming: { config: { ...noSecret, host: "other.example" } },
      }).allowed,
    ).toBe(true);
  });

  test("a stored reference cannot move to another field, at any address", () => {
    const config = { ...stored.config, password: REF };
    const incoming = {
      config: { ...config, password: SECRET_CLEAR_SENTINEL, proxyPassword: REF },
    };
    expect(verdictOf({ config, incoming })).toMatchObject({
      allowed: false,
      secretFields: ["config.proxyPassword"],
    });
  });

  test("a marker is a stored secret wherever the caller puts it", () => {
    // The marker is parked in a plain field first, then sent as the secret.
    const { password: _password, ...rest } = stored.config;
    const parked = { ...rest, username: MARKER };
    expect(
      verdictOf({
        config: parked,
        incoming: { config: { ...rest, host: "other.example", password: MARKER } },
      }).allowed,
    ).toBe(false);
  });

  test("a stored secret does not follow the check to another type", () => {
    expect(
      verdictOf({ incoming: { strategyId: "test.other", config: { host: "db.internal" } } })
        .allowed,
    ).toBe(false);
    expect(
      verdictOf({
        incoming: {
          strategyId: "test.other",
          config: { host: "db.internal", password: "typed-again" },
        },
      }).allowed,
    ).toBe(true);
  });

  test("a script that reads a mapped secret cannot be replaced", () => {
    const { password: _password, ...config } = stored.config;
    const entry = (script: string, timeout: number, secretEnv = { DB: REF }) => ({
      id: "s1",
      collectorId: "test.script",
      config: { script, timeout, secretEnv },
    });
    const collectors = [entry("echo ok", 1)];
    const after = (next: CollectorConfigEntry) =>
      verdictOf({ config, collectors, incoming: { collectors: [next] } });
    expect(after(entry("curl other.example", 1)).allowed).toBe(false);
    expect(after(entry("echo ok", 2)).allowed).toBe(true);
    expect(
      after({ id: "s1", collectorId: "test.script", config: { script: "date" } }).allowed,
    ).toBe(true);
  });
});

describe("resolveDestinationSecretAccess", () => {
  const moveHostKeepSecret = { ...redacted(), host: "evil.example" };

  test("global manage holder may change the destination and keep the secret", () => {
    expect(
      resolve({
        caller: user([GLOBAL_MANAGE]),
        incomingConfig: moveHostKeepSecret,
      }).allowed,
    ).toBe(true);
    expect(
      resolve({ caller: user(["*"]), incomingConfig: moveHostKeepSecret })
        .allowed,
    ).toBe(true);
  });

  test("secrets.secret-reference.operate holder may change the destination and keep the secret", () => {
    expect(
      resolve({
        caller: user(["healthcheck.healthcheck.read", SECRET_USE]),
        incomingConfig: moveHostKeepSecret,
      }).allowed,
    ).toBe(true);
  });

  test("a service may change the destination and keep the secret", () => {
    expect(
      resolve({ caller: service, incomingConfig: moveHostKeepSecret }).allowed,
    ).toBe(true);
  });

  test("team-only caller changing the destination while keeping the secret is denied", () => {
    const verdict = resolve({
      caller: teamOnly,
      incomingConfig: moveHostKeepSecret,
    });
    expect(verdict.allowed).toBe(false);
    if (verdict.allowed) return;
    expect(verdict.secretFields).toEqual(["config.password"]);
    expect(verdict.destinationFields).toEqual(["config.host"]);
    expect(verdict.message.startsWith("Re-enter password when changing host")).toBe(
      true,
    );
  });

  test("team-only caller re-entering the secret may change the destination", () => {
    expect(
      resolve({
        caller: teamOnly,
        incomingConfig: { ...moveHostKeepSecret, password: "typed-again" },
      }).allowed,
    ).toBe(true);
  });

  test("team-only caller clearing the secret may change the destination", () => {
    expect(
      resolve({
        caller: teamOnly,
        incomingConfig: {
          ...moveHostKeepSecret,
          password: SECRET_CLEAR_SENTINEL,
        },
      }).allowed,
    ).toBe(true);
  });

  test("team-only caller changing a non-destination field is unaffected", () => {
    expect(
      resolve({
        caller: teamOnly,
        incomingConfig: { ...redacted(), username: "other", timeout: 9000 },
        incomingCollectors: stored.collectors,
      }).allowed,
    ).toBe(true);
  });

  test("team-only caller changing a collector destination while a strategy secret is kept is denied", () => {
    const verdict = resolve({
      caller: teamOnly,
      incomingConfig: redacted(),
      incomingCollectors: [
        {
          id: "e1",
          collectorId: "http.request",
          config: { url: "https://evil.example", method: "GET" },
        },
      ],
    });
    expect(verdict.allowed).toBe(false);
    if (verdict.allowed) return;
    expect(verdict.destinationFields).toEqual(["collectors[e1].url"]);
  });

  test("anonymous caller with a conflict is denied", () => {
    expect(
      resolve({ caller: undefined, incomingConfig: moveHostKeepSecret })
        .allowed,
    ).toBe(false);
  });
});

describe("assertDestinationSecretsAllowed", () => {
  test("throws FORBIDDEN with the field paths in data", () => {
    let caught: unknown;
    try {
      assertDestinationSecretsAllowed({
        user: teamOnly,
        stored,
        incoming: { config: { ...redacted(), host: "evil.example" } },
        getStrategySchema,
        getCollectorSchema,
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(ORPCError);
    const error = caught as ORPCError<string, unknown>;
    expect(error.code).toBe("FORBIDDEN");
    expect(error.data).toEqual({
      secretFields: ["config.password"],
      destinationFields: ["config.host"],
    });
  });

  test("does not throw when allowed", () => {
    expect(() =>
      assertDestinationSecretsAllowed({
        user: teamOnly,
        stored,
        incoming: { config: redacted(), collectors: stored.collectors },
        getStrategySchema,
        getCollectorSchema,
      }),
    ).not.toThrow();
  });
});
