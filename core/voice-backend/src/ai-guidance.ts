import type { AiGuidanceSection } from "@checkstack/ai-backend-api";
import { defaultCallFlowGraph, FLOW_LANGUAGES } from "@checkstack/voice-common";

/**
 * How an agent writes, changes and translates call flows. The German example
 * is the built-in alert call, so it can never drift from what the platform
 * accepts.
 */
export function buildCallFlowGuidance(): AiGuidanceSection[] {
  return [
    {
      id: "call-flows",
      label: "Writing and translating call flows",
      body:
        `A call flow has ONE language (\`language\`: ${FLOW_LANGUAGES.join(" or ")}; default en). Its calls speak and listen in it, ` +
        "and every text of its steps (prompts, say texts, confirmations, spoken phrases) is keyed by that code, for example " +
        '`{ "de": "..." }`. A missing text is rejected. German calls address the person with "Sie". ' +
        "To translate a flow, read it with {{tool:voice.getCallFlow}}, write every text and phrase in the new language under its code, " +
        "keep the `{{variables}}` exactly as they are, check it with {{tool:voice.validateFlow}} (pass `language`), and either " +
        "create a new flow with {{tool:voice.createCallFlow}} or change the existing one with {{tool:voice.updateCallFlow}}, " +
        "passing `language` together with the graph. Before a German flow is used, {{tool:voice.getVoiceStatus}} must report a voice " +
        "for `de` (and recognition when the flow has listen steps); otherwise say what to install with {{tool:voice.getSpeechLibrary}} " +
        "and {{tool:voice.installSpeechEntry}} (a German voice, and a Whisper model for many languages). " +
        "Variable values such as the problem title stay in the language Checkstack writes them in.\n\n" +
        `The built-in German alert call:\n${JSON.stringify(defaultCallFlowGraph({ language: "de" }))}`,
      tools: [
        "voice.createCallFlow",
        "voice.updateCallFlow",
        "voice.getCallFlow",
      ],
    },
  ];
}
