import {
  interpretCall,
  type FlowNodeRegistry,
  type VoiceProviderHost,
} from "@checkstack/voice-backend-api";
import {
  fillerPhrases,
  initialInterpreterState,
  type CallEvent,
  type CompiledCallFlow,
  type InterpreterState,
} from "@checkstack/voice-common";

import { TWILIO_PROVIDER_ID } from "../plugin-metadata";

/**
 * A voice platform stand-in for provider unit tests: it keeps the compiled
 * flow and interpreter state per call and applies reported events with the
 * real interpreter, like the platform's call reducer does. (The real
 * platform is exercised by the contract test.)
 */
export function createFakeHost({
  config,
  respond,
  nodes,
  thinkingSound = false,
  fillers = false,
  bargeIn = true,
}: {
  config: unknown;
  respond?: VoiceProviderHost["respond"];
  /** The flow node types the interpreter runs the call's nodes with. */
  nodes: FlowNodeRegistry;
  thinkingSound?: boolean;
  /** Whether calls say short phrases while the assistant works. */
  fillers?: boolean;
  bargeIn?: boolean;
}) {
  const calls = new Map<
    string,
    {
      providerId: string;
      flow: CompiledCallFlow;
      state: InterpreterState;
      status: string;
    }
  >();
  const events: CallEvent[] = [];
  const host: VoiceProviderHost = {
    flowNodes: nodes,
    async reportEvent({ providerId, event }) {
      const call = calls.get(event.callId);
      if (!call || call.providerId !== providerId) return;
      events.push(event);
      switch (event.type) {
        case "answered": {
          call.state = interpretCall({
            flow: call.flow,
            state: call.state,
            event: { type: "start" },
            nodes,
          }).state;
          break;
        }
        case "digits": {
          call.state = interpretCall({
            flow: call.flow,
            state: call.state,
            event: {
              type: "digits",
              stepId: event.stepId,
              digits: event.digits,
            },
            nodes,
          }).state;
          break;
        }
        case "speech": {
          const reply = event.reply ? { reply: event.reply } : {};
          call.state = interpretCall({
            flow: call.flow,
            state: call.state,
            event: {
              type: "speech",
              stepId: event.stepId,
              text: event.text,
              confidence: event.confidence,
              ...reply,
            },
            nodes,
          }).state;
          break;
        }
        case "timeout": {
          call.state = interpretCall({
            flow: call.flow,
            state: call.state,
            event: { type: "timeout", stepId: event.stepId },
            nodes,
          }).state;
          break;
        }
        case "completed": {
          if (call.state.status !== "done")
            call.state = interpretCall({
              flow: call.flow,
              state: call.state,
              event: { type: "hangup" },
              nodes,
            }).state;
          break;
        }
        default: {
          break;
        }
      }
      call.status = event.type;
    },
    async getCall({ providerId, callId }) {
      const call = calls.get(callId);
      if (!call || call.providerId !== providerId) return;
      return {
        callId,
        status: call.status as never,
        flow: call.flow,
        state: call.state,
      };
    },
    respond: respond ?? (async () => {}),
    async thinkingSound() {
      return thinkingSound;
    },
    async fillerPhrases({ providerId, callId }) {
      const call = calls.get(callId);
      if (!fillers || !call || call.providerId !== providerId) return;
      return fillerPhrases({ locale: call.flow.locale });
    },
    async bargeIn() {
      return bargeIn;
    },
    async resolveConfig() {
      return config;
    },
  };
  return {
    host,
    events,
    add({
      callId,
      flow,
      providerId = TWILIO_PROVIDER_ID,
    }: {
      callId: string;
      flow: CompiledCallFlow;
      providerId?: string;
    }) {
      calls.set(callId, {
        providerId,
        flow,
        state: initialInterpreterState(),
        status: "placing",
      });
    },
    state: ({ callId }: { callId: string }) => calls.get(callId)?.state,
  };
}
