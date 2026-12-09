import { describe, expect, it } from "bun:test";
import type { UsageReportingLevel } from "@checkstack/usage-reporting-common";
import { createUsageRecorder } from "./recorder";
import { createInMemoryUsageStore } from "./testing/in-memory-store";

const NOW = new Date("2026-03-05T10:00:00.000Z");

function setup({ level }: { level: UsageReportingLevel }) {
  const store = createInMemoryUsageStore();
  let current = level;
  const recorder = createUsageRecorder({
    store,
    readLevel: async () => current,
    readFirstPartyPluginIds: async () => ["catalog", "incident", "ai"],
    now: () => NOW,
  });
  return {
    store,
    recorder,
    setCurrent: (next: UsageReportingLevel) => {
      current = next;
    },
  };
}

describe("usage recorder", () => {
  it("is a no-op before the level is known and while off", async () => {
    const { store, recorder } = setup({ level: "off" });
    recorder.recordFeature({ key: "incident.incidents_opened", by: 1 });
    expect(recorder.recordUiEvents({ events: { routeViews: [{ routeId: "catalog.systems", count: 1 }], navSources: [], legacyRedirects: 0, notFound: 0 } })).toBe(false);
    await recorder.flush();
    expect(store.counters.size).toBe(0);
  });

  it("is a no-op at basic", async () => {
    const { store, recorder } = setup({ level: "basic" });
    await recorder.flush(); // learns the level
    recorder.recordFeature({ key: "incident.incidents_opened", by: 1 });
    await recorder.flush();
    expect(store.counters.size).toBe(0);
  });

  it("batches feature increments into one upsert per key at usage", async () => {
    const { store, recorder } = setup({ level: "usage" });
    await recorder.flush();
    recorder.recordFeature({ key: "incident.incidents_opened", by: 1 });
    recorder.recordFeature({ key: "incident.incidents_opened", by: 2 });
    recorder.recordFeature({ key: "ai.tool_calls.catalog_listSystems", by: 1 });
    await recorder.flush();
    expect(Object.fromEntries(store.counters)).toEqual({
      "2026-03-05|f:incident.incidents_opened": 3,
      "2026-03-05|f:ai.tool_calls.catalog_listSystems": 1,
    });
  });

  it("rejects keys outside the vocabulary", async () => {
    const { store, recorder } = setup({ level: "usage" });
    await recorder.flush();
    recorder.recordFeature({ key: "free text from a user", by: 1 });
    recorder.recordFeature({ key: "incident.incidents_opened", by: -4 });
    await recorder.flush();
    expect(store.counters.size).toBe(0);
  });

  it("records UI events at usage", async () => {
    const { store, recorder } = setup({ level: "usage" });
    await recorder.flush();
    const accepted = recorder.recordUiEvents({
      events: {
        routeViews: [{ routeId: "catalog.systems", count: 4 }],
        navSources: [{ source: "sidebar", count: 2 }],
        legacyRedirects: 1,
        notFound: 0,
      },
    });
    await recorder.flush();
    expect(accepted).toBe(true);
    expect(Object.fromEntries(store.counters)).toEqual({
      "2026-03-05|r:catalog.systems": 4,
      "2026-03-05|n:sidebar": 2,
      "2026-03-05|x:legacy": 1,
    });
  });

  it("records errors only at the errors level", async () => {
    const usage = setup({ level: "usage" });
    await usage.recorder.flush();
    const fingerprint = { errorClass: "TypeError", locationHash: "0123456789abcdef", pluginId: "catalog" };
    usage.recorder.recordBackendError({ fingerprint });
    expect(usage.recorder.recordClientErrors({ errors: [{ ...fingerprint, count: 1 }] })).toBe(false);
    await usage.recorder.flush();
    expect(usage.store.errors.size).toBe(0);

    const errors = setup({ level: "errors" });
    await errors.recorder.flush();
    errors.recorder.recordBackendError({ fingerprint });
    errors.recorder.recordBackendError({ fingerprint });
    expect(errors.recorder.recordClientErrors({ errors: [{ ...fingerprint, count: 3 }] })).toBe(true);
    await errors.recorder.flush();
    expect(Object.fromEntries(errors.store.errors)).toEqual({
      "2026-03-05|backend|TypeError|0123456789abcdef|catalog": 2,
      "2026-03-05|frontend|TypeError|0123456789abcdef|catalog": 3,
    });
  });

  it("discards buffered data when the level dropped before the flush", async () => {
    const { store, recorder, setCurrent } = setup({ level: "usage" });
    await recorder.flush();
    recorder.recordFeature({ key: "incident.incidents_opened", by: 1 });
    setCurrent("off");
    await recorder.flush();
    expect(store.counters.size).toBe(0);
  });

  it("setLevel takes effect immediately for the next record", async () => {
    const { store, recorder } = setup({ level: "usage" });
    recorder.setLevel({ level: "usage" });
    recorder.recordFeature({ key: "incident.incidents_opened", by: 1 });
    await recorder.flush();
    expect(store.counters.size).toBe(1);
  });

  describe("third-party identifiers", () => {
    it("never counts the pages of a third-party plugin", async () => {
      const { store, recorder } = setup({ level: "usage" });
      await recorder.flush();
      recorder.recordUiEvents({
        events: {
          routeViews: [
            { routeId: "catalog.systems", count: 1 },
            { routeId: "acme-billing.invoices", count: 9 },
          ],
          navSources: [],
          legacyRedirects: 0,
          notFound: 0,
        },
      });
      await recorder.flush();
      expect(Object.fromEntries(store.counters)).toEqual({
        "2026-03-05|r:catalog.systems": 1,
      });
    });

    it("drops all route views while the first-party set cannot be read", async () => {
      const store = createInMemoryUsageStore();
      const recorder = createUsageRecorder({
        store,
        readLevel: async () => "usage",
        readFirstPartyPluginIds: async () => {
          throw new Error("db down");
        },
        now: () => NOW,
      });
      await recorder.flush();
      recorder.recordUiEvents({
        events: { routeViews: [{ routeId: "catalog.systems", count: 1 }], navSources: [], legacyRedirects: 0, notFound: 0 },
      });
      await recorder.flush();
      expect(store.counters.size).toBe(0);
    });

    it("stores third-party error plugin ids as unknown and odd classes as Error", async () => {
      const { store, recorder } = setup({ level: "errors" });
      await recorder.flush();
      const base = { locationHash: "0123456789abcdef" };
      recorder.recordBackendError({
        fingerprint: { ...base, errorClass: "AcmeBillingError", pluginId: "acme-billing" },
      });
      recorder.recordClientErrors({
        errors: [{ ...base, errorClass: "AcmeUiError", pluginId: "acme-ui", count: 2 }],
      });
      await recorder.flush();
      expect(Object.fromEntries(store.errors)).toEqual({
        "2026-03-05|backend|Error|0123456789abcdef|unknown": 1,
        "2026-03-05|frontend|Error|0123456789abcdef|unknown": 2,
      });
    });
  });

  it("caps the distinct error fingerprints stored per day", async () => {
    const { store, recorder } = setup({ level: "errors" });
    await recorder.flush();
    // Distinct hashes: more than one flush buffer holds is not needed, the
    // per-day cap applies across flushes.
    for (let batch = 0; batch < 2; batch++) {
      for (let index = 0; index < 400; index++) {
        recorder.recordBackendError({
          fingerprint: {
            errorClass: "Error",
            locationHash: (batch * 1000 + index).toString(16).padStart(16, "0"),
            pluginId: "catalog",
          },
        });
      }
      await recorder.flush();
    }
    expect(store.errors.size).toBe(500);
  });
});
