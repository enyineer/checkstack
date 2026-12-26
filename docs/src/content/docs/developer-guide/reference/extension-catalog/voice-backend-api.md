---
title: "Extension catalog: voice-backend-api"
description: "Slots and extension points defined by the voice-backend-api plugin: ids, contexts, interfaces and usage examples."
---

Slots and extension points owned by `@checkstack/voice-backend-api`. This page is generated from the source; see the [extension catalog](/checkstack/developer-guide/reference/extension-catalog/) for all plugins.

## Backend extension points

### `voice.callConversation`

Contribute the assistant that writes assistant-composed call texts and understands spoken replies.

- Export: `callConversationEngineExtensionPoint` from `@checkstack/voice-backend-api`
- Defined in: `core/voice-backend-api/src/index.ts`
- Interface: `CallConversationEngineExtensionPoint`

Interface (`CallConversationEngineExtensionPoint`):

```ts
/** The plugin that contributes is bound by the host; never pass its metadata. */
register(engine: CallConversationEngine): void;
```

Usage:

```ts
import { callConversationEngineExtensionPoint } from "@checkstack/voice-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(callConversationEngineExtensionPoint).register(engine); // engine: CallConversationEngine
```

### `voice.flowNodeType`

Contribute a node type that call flows can use: its configuration, ports, compile and run behavior.

- Export: `flowNodeTypeExtensionPoint` from `@checkstack/voice-backend-api`
- Defined in: `core/voice-backend-api/src/flow-node.ts`
- Interface: `FlowNodeTypeExtensionPoint`

Interface (`FlowNodeTypeExtensionPoint`):

```ts
/** Contribute a flow node type. The registry qualifies its id with your plugin id (`myplugin.<id>`). */
register(definition: FlowNodeTypeDefinition): void;
```

Usage:

```ts
import { flowNodeTypeExtensionPoint } from "@checkstack/voice-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(flowNodeTypeExtensionPoint).register(definition); // definition: FlowNodeTypeDefinition
```

### `voice.provider`

Contribute a phone provider (SIP, Twilio, ...) that places phone calls and reports what happens on them.

- Export: `voiceProviderExtensionPoint` from `@checkstack/voice-backend-api`
- Defined in: `core/voice-backend-api/src/index.ts`
- Interface: `VoiceProviderExtensionPoint`

Interface (`VoiceProviderExtensionPoint`):

```ts
/** The plugin that contributes is bound by the host; never pass its metadata. */
register<TConfig>(provider: VoiceProvider<TConfig>): void;
```

Usage:

```ts
import { voiceProviderExtensionPoint } from "@checkstack/voice-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(voiceProviderExtensionPoint).register(provider); // provider: VoiceProvider<TConfig>
```

### `voice.speechLibrary`

Contribute a text-to-speech or speech-to-text engine to the speech library. The platform (voice-backend) DEFINES this contract; each engine SUPPLIES its entry: the metadata an administrator chooses by, the pinned artifacts it downloads (URL, SHA-256, size, license per file) and how it runs. The platform ships NO engine: every engine, the recommended voice included (`meta.recommendedRank`), is a plugin.

- Export: `speechLibraryExtensionPoint` from `@checkstack/voice-backend-api`
- Defined in: `core/voice-backend-api/src/speech-library.ts`
- Interface: `SpeechLibraryExtensionPoint`

Interface (`SpeechLibraryExtensionPoint`):

```ts
/** Add an entry to the library. The platform validates it (license rules included). The engine that speaks or listens for the entry registers through `ttsEngineExtensionPoint` (or the speech-to-text point) with `libraryEntryId` set to the entry's id. A duplicate entry id throws, naming both plugins; a plugin's entries leave with the plugin. */
register(args: SpeechLibraryRegisterArgs): SpeechLibraryRegistration;
```

Usage:

```ts
import { speechLibraryExtensionPoint } from "@checkstack/voice-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(speechLibraryExtensionPoint).register(args); // args: SpeechLibraryRegisterArgs
```

### `voice.speechToText`

Contribute a speech-to-text engine that turns a caller's spoken answer into text.

- Export: `speechToTextEngineExtensionPoint` from `@checkstack/voice-backend-api`
- Defined in: `core/voice-backend-api/src/index.ts`
- Interface: `SpeechToTextEngineExtensionPoint`

Interface (`SpeechToTextEngineExtensionPoint`):

```ts
/** The plugin that contributes is bound by the host; never pass its metadata. */
register(engine: SpeechToTextEngine): void;
```

Usage:

```ts
import { speechToTextEngineExtensionPoint } from "@checkstack/voice-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(speechToTextEngineExtensionPoint).register(engine); // engine: SpeechToTextEngine
```

### `voice.ttsEngine`

Contribute a text-to-speech engine that turns call prompts into telephony audio.

- Export: `ttsEngineExtensionPoint` from `@checkstack/voice-backend-api`
- Defined in: `core/voice-backend-api/src/index.ts`
- Interface: `TtsEngineExtensionPoint`

Interface (`TtsEngineExtensionPoint`):

```ts
/** The plugin that contributes is bound by the host; never pass its metadata. */
register(engine: TtsEngine): void;
```

Usage:

```ts
import { ttsEngineExtensionPoint } from "@checkstack/voice-backend-api";

// in createBackendPlugin({ register(env) { env.registerInit({ init: async () => { ... } }) } })
// (never in register() itself: getExtensionPoint is refused there)
env.getExtensionPoint(ttsEngineExtensionPoint).register(engine); // engine: TtsEngine
```
