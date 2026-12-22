import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { voiceContract } from "./rpc-contract";

/**
 * Settings > Organization > Voice calls (`/settings/voice`): the call flows
 * (what a call says, what each key does) and the voice provider that places
 * calls. A flow is built on its own full page (`/builder/new`, `/builder/:flowId`).
 */
export const voiceSettingsPage = defineSettingsPage({
  pluginId: pluginMetadata.pluginId,
  id: "voice",
  group: "organization",
  label: "Voice calls",
  description:
    "What phone calls say, what each key press does, and the provider that places them.",
  icon: "PhoneCall",
  routes: { page: "home" },
  keywords: [
    "call",
    "phone",
    "sip",
    "twilio",
    "dtmf",
    "press 1",
    "ivr",
    "paging",
  ],
  order: 6,
  subRoutes: [
    {
      path: "/builder/new",
      label: "New call flow",
      key: "newFlow",
      gate: { procedure: voiceContract.createCallFlow },
    },
    {
      path: "/builder/:flowId",
      label: "Call flow",
      key: "editFlow",
      gate: { procedure: voiceContract.updateCallFlow },
    },
  ],
  sections: [
    {
      id: "flows",
      label: "Call flows",
      description:
        "The call builder: the steps a call speaks, the keys it listens for and what each key does.",
      keywords: [
        "builder",
        "press 1 to acknowledge",
        "prompt",
        "keys",
        "language",
      ],
      // Lists the flows: open to whoever may create or change one.
      gate: {
        any: [
          { procedure: voiceContract.createCallFlow },
          { procedure: voiceContract.updateCallFlow },
        ],
      },
      aiTools: [
        "voice.listCallFlows",
        "voice.getCallFlow",
        "voice.listFlowNodeTypes",
        "voice.validateFlow",
        "voice.createCallFlow",
        "voice.updateCallFlow",
        "voice.deleteCallFlow",
        "voice.testCall",
      ],
    },
    {
      id: "provider",
      label: "Voice provider",
      description: "Which provider places calls and its credentials.",
      keywords: ["twilio", "sip", "trunk", "credentials"],
      gate: { procedure: voiceContract.setProviderConfig },
      aiTools: [
        "voice.listProviders",
        "voice.getProviderConfig",
        "voice.setProviderConfig",
        "voice.setActiveProvider",
      ],
    },
    {
      id: "speech",
      label: "Speech providers",
      description:
        "The speech library: install a local engine, connect a speech server or choose a cloud option for text to speech and speech recognition.",
      keywords: [
        "speech to text",
        "text to speech",
        "tts",
        "stt",
        "listen",
        "voice answer",
        "model",
        "download",
        "library",
      ],
      gate: { procedure: voiceContract.installSpeechEntry },
      aiTools: [
        "voice.getSpeechLibrary",
        "voice.installSpeechEntry",
        "voice.uninstallSpeechEntry",
        "voice.configureSpeechServer",
        "voice.testSpeechServer",
        "voice.setSpeechDefaults",
        "voice.setSpeechVoice",
        "voice.previewSpeech",
      ],
    },
    {
      id: "pronunciations",
      label: "Pronunciations",
      description:
        "How voice calls say words of your own, such as product names. Applies to every text a call speaks.",
      keywords: [
        "pronunciation",
        "pronounce",
        "say",
        "word",
        "ipa",
        "phonetic",
        "mispronounced",
        "name",
      ],
      gate: { procedure: voiceContract.addPronunciation },
      aiTools: [
        "voice.listPronunciations",
        "voice.addPronunciation",
        "voice.updatePronunciation",
        "voice.deletePronunciation",
      ],
    },
    {
      id: "assistant",
      label: "Assistant",
      description:
        "Which AI connection phone calls use to write speech and understand spoken answers.",
      keywords: ["ai", "connection", "llm", "spend cap", "assistant"],
      gate: { procedure: voiceContract.setAssistantSettings },
      aiTools: ["voice.getAssistantSettings", "voice.setAssistantSettings"],
    },
  ],
});
