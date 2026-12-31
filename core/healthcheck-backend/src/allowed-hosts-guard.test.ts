import { describe, expect, it, mock } from "bun:test";
import { z } from "zod";
import { configString, secret, Versioned } from "@checkstack/common";
import { allowedHostsConfig } from "@checkstack/healthcheck-backend-api";
import type { CheckConnectionConfig } from "./allowed-hosts-guard";
import { missingAllowedHostsMessage } from "./allowed-hosts-guard";
import { createHealthCheckMutations } from "./config-mutations";

/**
 * A check that has credentials and lets an environment or system field decide
 * its host is not stored without a list of allowed hosts, whoever writes it
 * (RPC router, GitOps, AI tools): the rule sits in the one write path.
 */
const STRATEGY = "healthcheck-db.db";
const strategy = {
  label: "Database",
  config: new Versioned({
    version: 1,
    schema: z.object({
      host: configString({ "x-templatable": true, "x-destination": true }),
      password: secret({ id: "password" }).optional(),
      ...allowedHostsConfig,
    }),
  }),
};
const registry = {
  getStrategy: (id: string) => (id === STRATEGY ? strategy : undefined),
  getStrategiesWithMeta: () => [],
} as never;
const QUERY = "healthcheck-db.query";
const queryCollector = {
  collector: {
    config: new Versioned({
      version: 1,
      schema: z.object({ query: z.string(), token: secret({ id: "token" }).optional() }),
    }),
  },
};
const collectorRegistry = {
  getCollector: (id: string) => (id === QUERY ? queryCollector : undefined),
  getCollectors: () => [],
} as never;

const check = (config: Record<string, unknown>): CheckConnectionConfig => ({
  strategyId: STRATEGY,
  config,
});
const open = { host: "{{ environment.host }}", password: "__hcsecret__:kept" };

const isRefused = (next: CheckConnectionConfig, stored?: CheckConnectionConfig): boolean =>
  missingAllowedHostsMessage({ next, stored, registry, collectorRegistry }) !== undefined;

describe("missingAllowedHostsMessage", () => {
  it("refuses a new check until the list is filled in", () => {
    expect(isRefused(check(open))).toBe(true);
    expect(isRefused(check({ ...open, allowedHosts: ["db.example.com"] }))).toBe(false);
    expect(isRefused(check({ ...open, password: undefined }))).toBe(false);
  });

  it("lets a stored check pass while its connection stays as it is", () => {
    expect(isRefused(check({ ...open }), check(open))).toBe(false);
    expect(isRefused(check({ ...open, allowedHosts: undefined }), check(open))).toBe(false);
    expect(isRefused(check({ ...open, timeout: 5 }), check(open))).toBe(true);
    expect(
      isRefused(check(open), check({ ...open, allowedHosts: ["db.example.com"] })),
    ).toBe(true);
  });

  it("lets a manifest repeat the literal secret the stored check holds a marker for", () => {
    const literal = { ...open, password: "typed in the manifest" };
    expect(isRefused(check(literal), check(open))).toBe(false);
    // Anything that changes where the credential goes still asks.
    expect(isRefused(check({ ...literal, host: "{{ system.metadata.host }}" }), check(open))).toBe(true);
    // So does a credential the check did not have, or another reference.
    expect(isRefused(check(literal), check({ host: open.host }))).toBe(true);
    const reference = (name: string) => check({ ...open, password: `\${{ secrets.${name} }}` });
    expect(isRefused(reference("B"), reference("A"))).toBe(true);
    expect(isRefused(reference("A"), reference("A"))).toBe(false);
  });

  it("does the same for the secrets of a check item", () => {
    const withItem = (config: Record<string, unknown>) => ({
      ...check(open),
      collectors: [{ collectorId: QUERY, config }],
    });
    const stored = withItem({ query: "select 1", token: "__hcsecret__:token" });
    expect(isRefused(withItem({ query: "select 1", token: "literal" }), stored)).toBe(false);
    expect(isRefused(withItem({ query: "select 2", token: "literal" }), stored)).toBe(true);
    expect(
      isRefused(withItem({ query: "select 1", token: "literal" }), withItem({ query: "select 1" })),
    ).toBe(true);
  });

  it("says nothing about a check whose plugin is not installed", () => {
    expect(isRefused({ ...check(open), strategyId: "gone.gone" })).toBe(false);
  });
});

describe("the write path", () => {
  const actor = { source: "api" as const, name: "tester" };
  const build = () => {
    const service = {
      getConfiguration: async () => ({ id: "cfg-1", name: "Orders", ...check(open) }),
      createConfiguration: mock(async () => ({ id: "cfg-1", name: "Orders" })),
      createAndAssign: mock(async () => ({ id: "cfg-1", name: "Orders" })),
      updateConfigurationDetailed: mock(async () => undefined),
      // A blank password means "keep the stored one", as in the real merge.
      restoreSecretsForValidation: async ({ config }: { config: Record<string, unknown> }) => ({
        config: { ...config, password: config.password ?? open.password },
        collectors: undefined,
      }),
    };
    const mutations = createHealthCheckMutations({
      service: service as never,
      database: {} as never,
      registry,
      collectorRegistry,
      catalogClient: {} as never,
      cache: undefined,
      getEmitHook: () => undefined,
      logger: { debug() {}, info() {}, warn() {}, error() {} } as never,
    });
    return { service, mutations };
  };
  const refusal = {
    code: "BAD_REQUEST",
    data: { issues: [{ path: ["config", "allowedHosts"] }] },
  };
  const input = { name: "Orders", intervalSeconds: 60, strategyId: STRATEGY, config: open };

  it("refuses both creates before anything is stored", async () => {
    const { service, mutations } = build();
    await expect(mutations.createConfiguration({ input, actor })).rejects.toMatchObject(refusal);
    await expect(
      mutations.createAndAssign({
        input: { configuration: input, systemId: "sys-1" } as never,
        actor,
        queueManager: {} as never,
      }),
    ).rejects.toMatchObject(refusal);
    expect(service.createConfiguration).not.toHaveBeenCalled();
    expect(service.createAndAssign).not.toHaveBeenCalled();
  });

  it("counts a kept password in an update, and lets an unchanged check through", async () => {
    const { service, mutations } = build();
    const update = (body: { name?: string; config?: Record<string, unknown> }, mergeSecrets = true) =>
      mutations.updateConfiguration({
        id: "cfg-1",
        body,
        actor,
        mergeSecrets,
        queueManager: {} as never,
      });
    await expect(
      update({ config: { host: "{{ system.metadata.host }}" } }),
    ).rejects.toMatchObject(refusal);
    expect(service.updateConfigurationDetailed).not.toHaveBeenCalled();

    await update({ name: "Renamed" });
    await update({ config: { host: open.host } });
    // GitOps writes the whole truth: without a password there is none to protect.
    await update({ config: { host: "{{ system.metadata.host }}" } }, false);
    await update({ config: { host: open.host, allowedHosts: ["*.example.com"] } });
    expect(service.updateConfigurationDetailed).toHaveBeenCalledTimes(4);
  });
});
