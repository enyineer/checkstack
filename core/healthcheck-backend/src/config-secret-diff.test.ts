import { describe, expect, it } from "bun:test";
import { z } from "zod";
import { configSecret } from "@checkstack/backend-api";
import { healthcheckSecretMarker } from "@checkstack/healthcheck-common";
import { REDACTED_VALUE } from "./config-change-log";
import {
  buildSecretChanges,
  SECRET_UPDATED_VALUE,
} from "./config-secret-diff";

const strategySchema = z.object({
  url: z.string(),
  password: configSecret({ id: "password" }).optional(),
});
const collectorSchema = z.object({
  token: configSecret({ id: "token" }).optional(),
});

const marker = healthcheckSecretMarker("password");
const ref = (name: string) => `\${{ secrets.${name} }}`;

describe("buildSecretChanges", () => {
  it("reports a newly typed inline secret without its value", async () => {
    const changes = await buildSecretChanges({
      strategySchema,
      getCollectorSchema: () => collectorSchema,
      before: { config: { url: "u", password: marker }, collectors: [] },
      after: { config: { url: "u", password: marker }, collectors: [] },
      incoming: { config: { url: "u", password: "hunter2" } },
    });
    expect(changes).toEqual([
      {
        path: "config.password",
        before: REDACTED_VALUE,
        after: SECRET_UPDATED_VALUE,
      },
    ]);
    expect(JSON.stringify(changes)).not.toContain("hunter2");
  });

  it("ignores a blank (keep existing) or marker (unchanged) secret", async () => {
    const changes = await buildSecretChanges({
      strategySchema,
      getCollectorSchema: () => collectorSchema,
      before: { config: { url: "u", password: marker }, collectors: [] },
      after: { config: { url: "u", password: marker }, collectors: [] },
      incoming: { config: { url: "u", password: "" } },
    });
    expect(changes).toEqual([]);
    expect(
      await buildSecretChanges({
        strategySchema,
        getCollectorSchema: () => collectorSchema,
        before: { config: { url: "u", password: marker }, collectors: [] },
        after: { config: { url: "u", password: marker }, collectors: [] },
        incoming: { config: { url: "u", password: marker } },
      }),
    ).toEqual([]);
  });

  it("lists secret references that were added or removed, names only", async () => {
    const changes = await buildSecretChanges({
      strategySchema,
      getCollectorSchema: () => collectorSchema,
      before: {
        config: { url: "u", password: ref("OLD_PASSWORD") },
        collectors: [],
      },
      after: {
        config: { url: "u", password: ref("NEW_PASSWORD") },
        collectors: [],
      },
    });
    expect(changes).toEqual([
      {
        path: "secrets",
        before: "OLD_PASSWORD",
        after: "NEW_PASSWORD",
      },
    ]);
  });

  it("covers collector secrets and references used in non-secret fields", async () => {
    const changes = await buildSecretChanges({
      strategySchema,
      getCollectorSchema: () => collectorSchema,
      before: {
        config: { url: "u" },
        collectors: [{ id: "c1", collectorId: "x", config: {} }],
      },
      after: {
        config: { url: "u", header: ref("API_KEY") },
        collectors: [{ id: "c1", collectorId: "x", config: {} }],
      },
      incoming: {
        config: { url: "u", header: ref("API_KEY") },
        collectors: [
          { id: "c1", collectorId: "x", config: { token: "abc" } },
        ],
      },
    });
    expect(changes).toEqual([
      { path: "secrets", before: null, after: "API_KEY" },
      {
        path: "collectors.c1.config.token",
        before: REDACTED_VALUE,
        after: SECRET_UPDATED_VALUE,
      },
    ]);
  });

  it("reports nothing when no secret was touched", async () => {
    expect(
      await buildSecretChanges({
        strategySchema,
        getCollectorSchema: () => collectorSchema,
        before: { config: { url: "a" }, collectors: [] },
        after: { config: { url: "b" }, collectors: [] },
        incoming: { config: { url: "b" } },
      }),
    ).toEqual([]);
  });

  it("skips collectors whose schema is gone (fails closed)", async () => {
    expect(
      await buildSecretChanges({
        strategySchema,
        getCollectorSchema: () => undefined,
        before: { config: { url: "u" }, collectors: [] },
        after: { config: { url: "u" }, collectors: [] },
        incoming: {
          config: { url: "u" },
          collectors: [{ id: "c1", collectorId: "gone", config: { token: "x" } }],
        },
      }),
    ).toEqual([]);
  });
});
