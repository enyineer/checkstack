import { defineSettingsPage } from "@checkstack/common";
import { pluginMetadata } from "./plugin-metadata";
import { voiceContract } from "./rpc-contract";

/**
 * Settings > Organization > Voice calls (`/settings/voice`): the call flows
 * (what a call says, what each key does) and the phone provider that places
 * calls. A flow is built on its own full page (`/builder/new`, `/builder/:flowId`).
 * The sections stand in the order a person sets calls up: who places them, what
 * they say, with which voice. Their ids are addresses and never change.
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
      id: "retention",
      order: 6,
      label: "Call history",
      description: "How long finished calls are kept.",
      keywords: ["retention", "days", "cleanup", "delete old", "call records"],
      gate: { procedure: voiceContract.setCallRetentionSettings },
      fields: [{ id: "retentionDays", label: "Keep finished calls for" }],
      aiTools: [
        "voice.getCallRetentionSettings",
        "voice.setCallRetentionSettings",
      ],
    },
    {
      id: "flows",
      order: 2,
      label: "Call flows",
      description: "What people hear when Checkstack calls, and what happens when they press a key.",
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
      order: 1,
      label: "Phone provider",
      description: "The service that places the calls, and its credentials.",
      keywords: ["twilio", "sip", "trunk", "credentials", "voice provider"],
      gate: { procedure: voiceContract.setProviderConfig },
      aiTools: [
        "voice.listProviders",
        "voice.getProviderConfig",
        "voice.getProviderHealth",
        "voice.setProviderConfig",
        "voice.setActiveProvider",
      ],
    },
    {
      id: "speech",
      order: 3,
      label: "Voices",
      description:
        "The voices calls speak with, and how calls understand spoken answers.",
      keywords: [
        "speech providers",
        "speech recognition",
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
      order: 4,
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
      order: 5,
      label: "Assistant",
      description:
        "Which AI connection phone calls use to write speech and understand spoken answers, and the sound heard while it thinks.",
      keywords: [
        "ai",
        "connection",
        "llm",
        "spend cap",
        "assistant",
        "thinking sound",
      ],
      gate: { procedure: voiceContract.setAssistantSettings },
      aiTools: [
        "voice.getAssistantSettings",
        "voice.setAssistantSettings",
        "voice.getCallSoundSettings",
        "voice.setCallSoundSettings",
      ],
    },
  ],
});
