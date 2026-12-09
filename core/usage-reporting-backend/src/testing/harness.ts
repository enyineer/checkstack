import { parseUsageReportingEnv } from "../env";
import { createUsageMetricsRegistry } from "../extension-point";
import type { BasicFacts } from "../facts";
import { createUsageRecorder } from "../recorder";
import { createUsageReportingService } from "../service";
import { createInMemoryUsageStore } from "./in-memory-store";

export const TEST_FACTS: BasicFacts = {
  version: "1.0.0",
  deployment: "docker",
  runtime: { bun: "1.4.4", os: "linux", arch: "x64" },
  infrastructure: { queue: "bullmq", cache: "redis" },
  firstPartyPlugins: ["@checkstack/catalog-backend"],
  firstPartyPluginIds: ["catalog", "healthcheck", "incident", "ai"],
  thirdPartyPluginCount: 0,
};

export const TEST_NOW = new Date("2026-03-05T10:00:00.000Z");

/** A fully wired in-memory service + recorder for router/job tests. */
export function createHarness({
  env = {},
  releaseVersion = "1.0.0",
}: {
  env?: Record<string, string | undefined>;
  releaseVersion?: string;
} = {}) {
  const store = createInMemoryUsageStore();
  const registry = createUsageMetricsRegistry();
  const usageEnv = parseUsageReportingEnv({ env });
  const recorderRef: { current?: ReturnType<typeof createUsageRecorder> } = {};
  const service = createUsageReportingService({
    store,
    env: usageEnv,
    releaseVersion,
    registry,
    loadFacts: async () => TEST_FACTS,
    recorder: { setLevel: (props) => recorderRef.current?.setLevel(props) },
    now: () => TEST_NOW,
    newId: () => "5f1c5a5e-8f5b-4c1e-9f0e-2f9f3c0f8a11",
  });
  const recorder = createUsageRecorder({
    store,
    readLevel: async () => {
      const effective = await service.getEffective();
      return effective.level;
    },
    readFirstPartyPluginIds: async () => TEST_FACTS.firstPartyPluginIds,
    now: () => TEST_NOW,
  });
  recorderRef.current = recorder;
  registry.attachSink(({ key, by }) => recorder.recordFeature({ key, by }));
  return { store, registry, service, recorder, usageEnv };
}
