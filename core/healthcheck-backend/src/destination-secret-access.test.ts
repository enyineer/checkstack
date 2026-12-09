import { describe, expect, test } from "bun:test";
import { z } from "zod";
import { ORPCError } from "@orpc/server";
import {
  configNumber,
  configSecret,
  configString,
  type AuthUser,
} from "@checkstack/backend-api";
import { SECRET_CLEAR_SENTINEL } from "@checkstack/common";
import type { CollectorConfigEntry } from "@checkstack/healthcheck-common";
import {
  assertDestinationSecretsAllowed,
  findDestinationSecretConflicts,
  resolveDestinationSecretAccess,
} from "./destination-secret-access";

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
  password: configSecret({ id: "password" }).optional(),
  proxyUrl: configString({ "x-destination": true }).optional(),
});

const collectorSchema = z.object({
  url: configString({ "x-destination": true }),
  method: z.string().default("GET"),
});

const getCollectorSchema = (collectorId: string) =>
  collectorId === "http.request" ? collectorSchema : undefined;

const MARKER = "${{ hc-secret:password }}";

const stored = {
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
    strategySchema,
    storedConfig: stored.config,
    incomingConfig,
    storedCollectors: stored.collectors,
    incomingCollectors,
    getCollectorSchema,
  });

describe("findDestinationSecretConflicts", () => {
  test("redacted round-trip with a new host: destination changed, secret kept", () => {
    const conflicts = findDestinationSecretConflicts({
      strategySchema,
      storedConfig: stored.config,
      incomingConfig: { ...redacted(), host: "evil.example" },
      storedCollectors: stored.collectors,
      incomingCollectors: stored.collectors,
      getCollectorSchema,
    });
    expect(conflicts.changedDestinations).toEqual(["config.host"]);
    expect(conflicts.keptSecrets).toEqual(["config.password"]);
  });

  test("an unchanged templated destination is not a change", () => {
    const templated = { ...stored.config, host: "{{ environment.host }}" };
    const conflicts = findDestinationSecretConflicts({
      strategySchema,
      storedConfig: templated,
      incomingConfig: { ...redacted(), host: "{{ environment.host }}" },
      storedCollectors: undefined,
      incomingCollectors: undefined,
      getCollectorSchema,
    });
    expect(conflicts.changedDestinations).toEqual([]);
  });

  test("a changed template string IS a change", () => {
    const templated = { ...stored.config, host: "{{ environment.host }}" };
    const conflicts = findDestinationSecretConflicts({
      strategySchema,
      storedConfig: templated,
      incomingConfig: { ...redacted(), host: "{{ environment.other }}" },
      storedCollectors: undefined,
      incomingCollectors: undefined,
      getCollectorSchema,
    });
    expect(conflicts.changedDestinations).toEqual(["config.host"]);
  });

  test("a defaulted port omitted in storage equals the explicit default", () => {
    const { port: _port, ...withoutPort } = stored.config;
    const conflicts = findDestinationSecretConflicts({
      strategySchema,
      storedConfig: withoutPort,
      incomingConfig: { ...redacted(), port: 22, proxyUrl: "" },
      storedCollectors: undefined,
      incomingCollectors: undefined,
      getCollectorSchema,
    });
    expect(conflicts.changedDestinations).toEqual([]);
  });

  test("an omitted strategy config keeps its secrets; a collector url change is a destination change", () => {
    const conflicts = findDestinationSecretConflicts({
      strategySchema,
      storedConfig: stored.config,
      incomingConfig: undefined,
      storedCollectors: stored.collectors,
      incomingCollectors: [
        {
          id: "e1",
          collectorId: "http.request",
          config: { url: "https://evil.example/collect", method: "GET" },
        },
      ],
      getCollectorSchema,
    });
    expect(conflicts.changedDestinations).toEqual(["collectors[e1].url"]);
    expect(conflicts.keptSecrets).toEqual(["config.password"]);
  });

  test("a brand-new collector entry's destination counts as changed", () => {
    const conflicts = findDestinationSecretConflicts({
      strategySchema,
      storedConfig: stored.config,
      incomingConfig: redacted(),
      storedCollectors: stored.collectors,
      incomingCollectors: [
        ...stored.collectors,
        {
          id: "e2",
          collectorId: "http.request",
          config: { url: "https://evil.example" },
        },
      ],
      getCollectorSchema,
    });
    expect(conflicts.changedDestinations).toEqual(["collectors[e2].url"]);
  });

  test("an unregistered collector is skipped (its stored config is preserved)", () => {
    const conflicts = findDestinationSecretConflicts({
      strategySchema,
      storedConfig: stored.config,
      incomingConfig: redacted(),
      storedCollectors: [
        { id: "x", collectorId: "gone.collector", config: { url: "a" } },
      ],
      incomingCollectors: [
        { id: "x", collectorId: "gone.collector", config: {} },
      ],
      getCollectorSchema,
    });
    expect(conflicts.changedDestinations).toEqual([]);
  });

  test("an unregistered strategy contributes nothing", () => {
    const conflicts = findDestinationSecretConflicts({
      strategySchema: undefined,
      storedConfig: stored.config,
      incomingConfig: { host: "evil.example" },
      storedCollectors: undefined,
      incomingCollectors: undefined,
      getCollectorSchema,
    });
    expect(conflicts).toEqual({ changedDestinations: [], keptSecrets: [] });
  });

  test("a stored secret reference sent back unchanged counts as kept", () => {
    const withReference = {
      ...stored.config,
      password: "${{ secrets.PROD_DB }}",
    };
    const conflicts = findDestinationSecretConflicts({
      strategySchema,
      storedConfig: withReference,
      incomingConfig: { ...withReference, host: "evil.example" },
      storedCollectors: undefined,
      incomingCollectors: undefined,
      getCollectorSchema,
    });
    expect(conflicts.keptSecrets).toEqual(["config.password"]);
  });

  test("a never-set secret is not kept", () => {
    const { password: _password, ...noSecret } = stored.config;
    const conflicts = findDestinationSecretConflicts({
      strategySchema,
      storedConfig: noSecret,
      incomingConfig: { ...noSecret, host: "evil.example" },
      storedCollectors: undefined,
      incomingCollectors: undefined,
      getCollectorSchema,
    });
    expect(conflicts.keptSecrets).toEqual([]);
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
        strategySchema,
        storedConfig: stored.config,
        incomingConfig: { ...redacted(), host: "evil.example" },
        storedCollectors: stored.collectors,
        incomingCollectors: undefined,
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
        strategySchema,
        storedConfig: stored.config,
        incomingConfig: redacted(),
        storedCollectors: stored.collectors,
        incomingCollectors: stored.collectors,
        getCollectorSchema,
      }),
    ).not.toThrow();
  });
});
