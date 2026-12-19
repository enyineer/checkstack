import { describe, expect, it } from "bun:test";
import { dumpOperationTypes } from "./dump-operation-types";

/**
 * `operationType` (query vs mutation) is derived from `ai.effect` by `proc()`.
 * The fixture was recorded from the hand-set values BEFORE the derivation
 * landed, so this proves the derivation changed no procedure's behavior: the
 * REST verb, the SDK, the API snapshots and the frontend hook kind all follow it.
 *
 * Re-record with `bun scripts/dump-operation-types.ts scripts/fixtures/operation-types.json`
 * ONLY for procedures that are new; an existing row must never change.
 */
const baseline: Record<
  string,
  { operationType: string; userType: string; ai: string }
> = await Bun.file(
  new URL("./fixtures/operation-types.json", import.meta.url),
).json();

const current = await dumpOperationTypes();

describe("operationType derivation", () => {
  it("resolves every recorded procedure to its recorded operationType", () => {
    const changed: string[] = [];
    for (const [key, row] of Object.entries(baseline)) {
      const now = current[key];
      // A procedure removed or renamed on purpose is the API snapshots' concern.
      if (now === undefined) continue;
      if (now.operationType !== row.operationType) {
        changed.push(`${key}: ${row.operationType} -> ${now.operationType}`);
      }
    }
    expect(changed).toEqual([]);
  });

  it("still covers (nearly) every recorded procedure", () => {
    const missing = Object.keys(baseline).filter((key) => !(key in current));
    expect(missing.length).toBeLessThan(Object.keys(baseline).length * 0.05);
  });

  it("derives read -> query and mutate / destructive -> mutation", () => {
    const wrong: string[] = [];
    for (const [key, row] of Object.entries(current)) {
      if (row.ai === "effect:mutate" || row.ai === "effect:destructive") {
        if (row.operationType !== "mutation") wrong.push(key);
      }
    }
    expect(wrong).toEqual([]);
  });

  it("allows an explicit mutation only for a read-effect POST", () => {
    const readPosts = Object.entries(current)
      .filter(
        ([, row]) => row.ai === "effect:read" && row.operationType === "mutation",
      )
      .map(([key]) => key);
    // Validate / test / preview calls that must not be cached or refetched like
    // queries: each makes an outbound request, spends tokens or CPU, or posts a
    // payload too large for a query string, and runs only from an explicit
    // button. A new entry is a deliberate decision, not a default: add it here
    // with the reason.
    const EXPECTED_READ_MUTATIONS = [
      "core/auth-common/src/rpc-contract.ts#AuthApi.contract.testStrategy",
      "core/automation-common/src/rpc-contract.ts#AutomationApi.contract.renderTemplate",
      "core/automation-common/src/rpc-contract.ts#AutomationApi.contract.validateDefinition",
      "core/cache-common/src/rpc-contract.ts#CacheApi.contract.testConnection",
      "core/gitops-common/src/rpc-contract.ts#GitOpsApi.contract.validateManifest",
      "core/healthcheck-common/src/rpc-contract.ts#HealthCheckApi.contract.testNow",
      "core/healthcheck-common/src/rpc-contract.ts#HealthCheckApi.contract.validateConfiguration",
      "core/integration-common/src/rpc-contract.ts#IntegrationApi.contract.getConnectionOptions",
      "core/integration-common/src/rpc-contract.ts#IntegrationApi.contract.testConnection",
      "core/integration-common/src/rpc-contract.ts#IntegrationApi.contract.testProviderConnection",
      "core/oncall-common/src/rpc-contract.ts#OncallApi.contract.testPagingSyncConnection",
      "core/oncall-common/src/rpc-contract.ts#OncallApi.contract.testScheduleProvider",
      "core/outbound-proxy-common/src/rpc-contract.ts#OutboundProxyApi.contract.exportOfflineBundle",
      "core/outbound-proxy-common/src/rpc-contract.ts#OutboundProxyApi.contract.inspectCertificates",
      "core/outbound-proxy-common/src/rpc-contract.ts#OutboundProxyApi.contract.testDownload",
      "core/outbound-proxy-common/src/rpc-contract.ts#OutboundProxyApi.contract.testMirrorRule",
      "core/outbound-proxy-common/src/rpc-contract.ts#OutboundProxyApi.contract.testTlsHost",
      "core/pluginmanager-common/src/rpc-contract.ts#PluginManagerApi.contract.previewInstall",
      "core/queue-common/src/rpc-contract.ts#QueueApi.contract.testConnection",
      "core/secrets-common/src/rpc-contract.ts#SecretsApi.contract.testBackend",
      "core/telemetry-common/src/rpc-contract.ts#TelemetryApi.contract.testExistingSource",
      "core/telemetry-common/src/rpc-contract.ts#TelemetryApi.contract.testSourceConfig",
      "core/voice-common/src/rpc-contract.ts#VoiceApi.contract.previewAssistantText",
      "core/voice-common/src/rpc-contract.ts#VoiceApi.contract.previewSpeech",
      "core/voice-common/src/rpc-contract.ts#VoiceApi.contract.testProviderConnection",
      "core/voice-common/src/rpc-contract.ts#VoiceApi.contract.testSpeechServer",
      "plugins/backstage-common/src/rpc-contract.ts#BackstageApi.contract.previewIdentityMapping",
      "plugins/backstage-common/src/rpc-contract.ts#BackstageApi.contract.previewTeamSync",
    ];
    expect(readPosts.toSorted()).toEqual(EXPECTED_READ_MUTATIONS);
  });
});
