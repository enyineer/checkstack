import type {
  FlowNodeRegistry,
  VoiceProviderHost,
} from "@checkstack/voice-backend-api";
import { fillerPhrases } from "@checkstack/voice-common";
import type { CallService } from "./call-service";
import type { ProviderConfigService } from "./provider-config";

/**
 * The host a webhook-driven provider (Twilio) reports through. Every call is
 * read from the call record (Postgres), so the pod that receives a webhook
 * needs no state from the pod that placed the call. A provider only ever sees
 * or changes calls that were placed with it.
 */
export function createProviderHost({
  calls,
  providerConfig,
  flowNodes,
  thinkingSound,
  fillerPhrasesEnabled,
  bargeInEnabled,
}: {
  calls: Pick<CallService, "getRecord" | "handleProviderEvent" | "respondToSpeech">;
  providerConfig: Pick<ProviderConfigService, "resolve">;
  flowNodes: FlowNodeRegistry;
  thinkingSound: () => Promise<boolean>;
  fillerPhrasesEnabled: () => Promise<boolean>;
  bargeInEnabled: () => Promise<boolean>;
}): VoiceProviderHost {
  return {
    flowNodes,
    thinkingSound,
    async fillerPhrases({ providerId, callId }) {
      const row = await calls.getRecord({ callId });
      if (!row || row.providerId !== providerId) return;
      if (!(await fillerPhrasesEnabled())) return;
      return fillerPhrases({ locale: row.locale });
    },
    async bargeIn({ providerId, callId }) {
      const row = await calls.getRecord({ callId });
      if (!row || row.providerId !== providerId) return false;
      return bargeInEnabled();
    },
    async reportEvent({ providerId, event }) {
      const row = await calls.getRecord({ callId: event.callId });
      if (!row || row.providerId !== providerId) return;
      await calls.handleProviderEvent({ event });
    },
    async getCall({ providerId, callId }) {
      const row = await calls.getRecord({ callId });
      if (!row || row.providerId !== providerId) return;
      return {
        callId: row.callId,
        status: row.status,
        flow: row.compiledFlow,
        state: row.interpreterState,
      };
    },
    async respond({ providerId, callId, stepId, transcript }) {
      const row = await calls.getRecord({ callId });
      if (!row || row.providerId !== providerId) return;
      return calls.respondToSpeech({ callId, stepId, transcript });
    },
    resolveConfig: ({ providerId }) => providerConfig.resolve({ providerId }),
  };
}
