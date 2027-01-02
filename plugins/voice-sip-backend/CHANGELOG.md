# @checkstack/voice-sip-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/voice-backend-api@1.0.1
  - @checkstack/voice-common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Checkstack 1.0.0.

  The platform release (`@checkstack/release`, the Docker tag, About page and
  stamped SDK version) goes from 0.149 to 1.0.0. Every public package takes a
  major bump for the 1.0 release: packages on 0.x
  become 1.0.0, and the few packages already past 1.0 move to their next major.
  From here on the RPC contracts, `*-common` exports, extension points, slots,
  routes, GitOps kinds and the SDK follow semantic versioning and the API
  stability policy (per-plugin contract versions at `/api/<plugin>/v<N>/...` and
  `/rest/<plugin>/v<N>/...`, deprecation before removal, committed API
  snapshots).

  The breaking changes of this release are listed in the individual changesets
  and consolidated in the "Upgrading to 1.0" guide
  (`/checkstack/user-guide/installation/upgrading-to-1-0/`).

  This release fixes three bugs that every 0.x version has. The upgrade repairs
  what they left behind by itself:

  - With the BullMQ queue, failed background work was tried once and then dropped,
    and an event several parts of Checkstack waited for reached only one of them.
  - A secret inside a group of settings could be stored unencrypted and returned
    when the settings were read (the custom CA certificate of an LDAP sign-in, an
    early Vault credential, the backup of integration connections).
  - A plugin that changed its id started with empty tables next to its old data.

  BREAKING CHANGES:

  - Removed packages (no 1.0 release; stop depending on them): `@checkstack/infrastructure-common` and `@checkstack/infrastructure-frontend` are removed. The Queue and cache settings page lives in `@checkstack/queue-frontend` / `@checkstack/cache-frontend` (`/settings/queue-and-cache`); old `/infrastructure/config` URLs redirect.

### Minor Changes

- fe5dedc: Spoken conversations with the call assistant work better, and callers hear a quiet sound while Checkstack thinks.

  - Answers in ordinary prose are spoken, and the assistant knows what was said earlier on the call.
  - The assistant treats the announced problem as real and no longer reports that a system does not exist.
  - An answered question no longer uses up the step's retries, and the call asks "Anything else?" instead of repeating the whole prompt.
  - When the assistant has no answer, the call says so and asks again; the call history shows why.
  - A thinking sound is played while an answer is worked out (Settings > Voice calls > Assistant).
  - Speech recognition is told the names that occur in the call.
  - The default time for the assistant is 12 seconds (was 6).
  - The flow builder warns when "Not understood" of a phrase-only Listen step hangs up.
  - Providers: `CallConversationEngine.respond` receives `history`, `VoiceProviderHost` has `thinkingSound()`, `PlaceCallArgs` carries `thinkingSound`, and `FlowNodeRunContext.messages` has three new messages (the flow node scaffold test includes them). The Twilio provider adds the `wait` and `thinking.wav` webhooks and a database column.

- fe5dedc: Natural voices for phone calls on your own CPU. The new plugin `@checkstack/speech-neural-backend` adds Kokoro (recommended, Apache-2.0, 5 voices) and Kitten TTS (Apache-2.0, 11 voices) to the speech library through the public extension points. Models are install-on-request, pinned by SHA-256, downloaded through the platform outbound service into shared storage and reconciled per pod (the air-gapped upload works for them). Flite stays as a small robotic fallback. The "Install a voice" step recommends the entry with the highest `recommendedRank`, which Kokoro declares.

  Engine-independent platform features in `voice-backend`, working for any text to speech engine plugin:

  - Streaming: engines marked `chunked` are spoken in chunks of 3 to 10 words, the next chunk computed while the current one plays; the SIP provider plays `say` steps this way (`TtsSynthesizer.synthesizeStream`).
  - Clip cache in the shared `voice-tts-clips` storage namespace (engine, voice, locale, text) and background prerendering of the fixed texts of a call flow when it is saved, with garbage collection of clips of removed flows or texts.
  - Text normalization (ISO dates, clock times, phone numbers digit by digit, hyphenated words) and administrator pronunciations (respelling or IPA, Settings, Voice calls, Pronunciations), applied cluster-wide with `voice.provider` gating.
  - Voice choice per model (`setSpeechVoice`) and a server-side voice Preview (`previewSpeech`) in the library cards; requirements show cores and RAM per server that speaks.

  BREAKING CHANGES:

  - `TtsSynthesizer` has a required `synthesizeStream` method (`wholeSynthesizer` builds one from a plain `synthesize` for tests and simple engines).
  - `speechLibraryExtensionPoint.register` returns a registration with `localFiles()`; `SynthesizeArgs` carries `pronunciations`; `TtsEngine` has optional `chunked` and `pronunciations`; entries have optional `voices` and `meta.recommendedRank`; `effectiveCpuCount` moved to `@checkstack/voice-backend-api`.
  - The one-click recommended voice is no longer a hardcoded id: it is declared by entry metadata (`recommendedRank`).
  - New RPCs `setSpeechVoice`, `previewSpeech`, `listPronunciations`, `addPronunciation`, `updatePronunciation`, `deletePronunciation`; `getSpeechLibrary` entries have `voices`.
  - New tables `tts_clips`, `tts_clip_pins`, `voice_pronunciations` (new migration, append-only). State and scale: clips and pronunciations live in Postgres plus shared storage and the shared platform cache; every pod reads the same answer.

- fe5dedc: Raise a "Phone calls are not working" problem when the phone provider cannot place calls, before an alert call fails.

  The active provider is checked every five minutes without calling anybody, and every call says whether a failure was the provider's or the callee's. Whoever may manage the phone provider is told, on every channel except the phone. The provider settings show the reason and a Test button. A notification channel can now decline alert types with `acceptsAlertType`.

  A call that fails because the provider rejects the sign-in or is set up wrong is not dialed again. When every delivery to everybody on an escalation step has finally failed, with at least one failed phone call, the next step starts at once.

  BREAKING CHANGES:

  - `CALL_LIFECYCLE_EVENTS` is removed from `@checkstack/voice-common`. Use `CallEvent["type"]`.
  - A `failed` `CallEvent` requires `failure: { cause, stage?, message }` and no longer takes `detail`.
  - `VoiceProvider.testConnection` returns `PhoneConnectionTestOutcome`: a passed check needs `checked`, a failed one needs `failure`.

  Stored speech is rendered again when a speech engine's own settings change how it
  sounds (the speech server's address, model or voice): engines report it with the
  optional `TtsEngine.soundVersion`. A call whose alert was taken care of while its
  speech was prepared is not dialed.

- fe5dedc: Add TinyASR speech recognition for phone calls in 75 languages, and recognize answers while the caller speaks.

  - Add TinyASR language packs under Voices; each pack is installed and removed on its own. Where a pack for a call's language is installed, it is used unless you chose another engine for that language. Installations with Whisper do not change until a pack is added.
  - A finished answer ends after half a second of quiet instead of 0.9 seconds when the speech engine hears the end of a sentence.
  - Speech engines can now implement `openStream` and `prepare`, and speech library entries can declare `packs` and `gz` files.
  - The docs index now reflects the speech recognition pages.

- fe5dedc: The SIP trunk provider finds your phone provider's servers through SRV records and moves on to the next server when one does not answer or is unavailable (`503`). Link-local and cloud metadata addresses are refused, also when typed in. Set the provider port to something other than 5060 to skip the SRV lookup.

  It also removes spaces, slashes, brackets, dots and dashes from the caller number when dialing, signs in again with the time the provider asks for (`423 Interval Too Brief`), and explains a failed lookup or sign-in in plain words.

- fe5dedc: Voice speech engines are plugins and the voice contracts are frozen for 1.0. The voice platform was never released before this change, so no released API breaks; the list below is what a plugin author of the unreleased drafts must change.

  Changes since the unreleased drafts of the voice contract (none of these packages has been published to npm, so nothing is a breaking change for a released version):

  - `@checkstack/voice-backend` ships no engine and no library entry. Flite, espeak-ng, whisper.cpp, the OpenAI audio API and the self-hosted server moved to `speech-flite`, `speech-espeak`, `speech-whisper` and `speech-openai-compatible`; the Twilio speech entry moved to `voice-twilio`. Entry ids are unchanged, so installed engines, models and settings keep working.
  - Engine, provider, speech-to-text and call-assistant ids are stored and served plugin-qualified (`speech-flite.flite`, `voice-sip.sip`, `voice-twilio.twilio`, `voice.fake`). A migration (`0006_qualify_ids`) rewrites call history, saved provider settings, the active provider and the clip cache index. Providers that report through the provider host pass their qualified id.
  - `VoiceProvider`: `configSchema` becomes `config: Versioned<T>`, `usesPlatformSpeech` moves to `capabilities.usesPlatformSpeech`, `displayName` is `Text`, `test()` returns a `ConnectionTestOutcome` and is run by the new `testProviderConnection` procedure.
  - `TtsEngine` and `SpeechToTextEngine`: `displayName` is `Text`, `libraryEntryId` binds an engine to its library entry (the old `engineIdOf` mapping is gone), new optional `locales`, `voices`, `outputFormats`, `inputFormats`. `TtsAudioFormat` is the open `AudioFormat`. Both engine kinds and the platform transcriber share `TranscribeRequest` and `SpeechTranscript` (optional `language`, `segments`, `alternatives`).
  - `speechLibraryExtensionPoint.register` takes `{ entry, engineProblem?, testConnection? }` and returns `localFiles()`, `localProgram()` and `connection()`. Connection entries declare `connection` (`fixedBaseUrl`, defaults, placeholders), so no vendor is special-cased. Variant and voice labels are `Text`.
  - `SPEECH_PLATFORMS`, the artifact kind and the architecture list are open (`<os>-<arch>` platforms).
  - `voice.call.finished` carries open `outcome` and `status` strings: subscribers must ignore values they do not know.
  - `voice-backend-api` no longer exports the G.711 codec, the cgroup parsing (only `effectiveCpuCount`) or `applyRespellings`; the audio surface engines need is `parseWavPcm16`, `resamplePcm16`, `pcm16ToBytes`, `bytesToPcm16`, `prepareSpeechText`.
  - `testSpeechServer` answers the shared `ConnectionTestResult` (`ok`, `message`, `details`).

- fe5dedc: A phone call now says a short phrase such as "One moment, let me check." when the assistant needs more than a second for its answer, and one more when it takes much longer. The phrases are prepared ahead in the voice and language of the call, are never cut off by the answer, and can be turned off with **Say a short phrase first** under Settings > Voice calls > Assistant. Third-party phone providers get them as the optional `PlaceCallArgs.fillers`. The docs index of the assistant includes the description.
- fe5dedc: Call flows are graphs and the call builder is a flow editor. A flow is `{ nodes, edges, entryNodeId }`: Say, Ask for a key, Listen, Pause, Acknowledge/Decline and Hang up nodes, each with named outputs (one per key, "No answer", "Other key", "Done", one per spoken answer) that you connect to the next node. A loop must pass through a question or listen node, which has a retry limit; past it the call ends as a timeout. On a tablet or desktop the editor is an `@xyflow/react` canvas with an inspector, a node palette, auto layout and drag, tap or picker connections; on a phone it is an outline with a picker per output and a bottom sheet, plus a read-only pinch-zoom overview. Validation errors are structured (`{ nodeId?, port?, code, message }`), shown on the node and the output, and block Save. The interpreter, compiler, preview script, default flow, SIP and Twilio drivers and the assistant responder work on the graph; the assistant picks one of a listen node's spoken answers.

  Voice has not shipped, so there is no data migration for flow JSON, and the stored and API shape changes freely: from `steps` to `graph` (`createCallFlow`, `updateCallFlow`, `getCallFlow`, `testCall`; `nodeCount` replaces `stepCount` in the list), `CompiledCallFlow.steps` becomes `nodes` with `entryNodeId`, `InterpreterState.repeats` becomes `visits`, and `SpeechReply` uses `{ kind: "intent", intent }`. The `call_flows.steps` column is renamed to `graph` by a new migration that re-seeds the default flow in the new shape.

- fe5dedc: Call flow node types are open: a plugin contributes a node type (its configuration, its output ports, how it compiles and how it runs) and the flow editor renders it like a built-in one. The six built-in node types (`voice.say`, `voice.keypress`, `voice.listen`, `voice.pause`, `voice.action`, `voice.hangup`) are contributed by the voice plugin through the very same extension point. The voice platform was never released before this change, so no released API breaks; the list below is what an author of the unreleased drafts must change, and stored data is migrated.

  New for plugin authors:

  - `flowNodeTypeExtensionPoint` (`voice.flowNodeType`, one verb `register`) and `defineFlowNodeType` in `@checkstack/voice-backend-api`: a node type has a `Versioned` `config` (nodes are stored flat with a `configVersion`, so a later schema version migrates stored flows), ports declared as data derived from the configuration, `compile`, `enter` and `onEvent`, `Text` labels, an icon and a category. Registry: owned (`voice.flowNodeType`, ids qualified `<pluginId>.<id>`), a duplicate throws naming both plugins, node types leave with their plugin.
  - `defineFlowNodeEditor` and `FlowNodeEditorSlot` in `@checkstack/voice-common`: an optional editor for a node type; without one the inspector renders a generic form from the type's JSON Schema.
  - New RPCs `listFlowNodeTypes` (the catalog the editor renders: labels, icons, ports, JSON Schema, defaults), `validateFlow` (checks a draft against every node type's schema) and `previewFlow` (the readable script of a draft).

  What an author of the unreleased drafts must change:

  - A flow node is an envelope (`id`, `type`, `position?`, `endPorts?`, `configVersion?`) plus the fields of its node type, and `type` is a qualified node type id. `FlowNode`, `FlowNodeType`, `FLOW_NODE_TYPES`, `SayNode`, `KeypressNode`, `ListenNode`, `PauseNode`, `ActionNode`, `HangupNode`, `NODE_KINDS_WITH_PORTS` and the per-kind compiled node schemas are replaced by the loose envelope, `VOICE_NODE_TYPES`, the per-type config schemas (`SayConfigSchema`, ...) and `isCompiledListenNode`.
  - The compiler, interpreter, flow validator and preview take the node type registry: `compileCallFlow({ flow, locale, variables, nodes })` and `previewCallScript({ ..., nodes })` are async, `interpretCall({ flow, state, event, nodes })`, `validateCallFlow({ graph, catalog, configIssues? })` (structure only; `validateFlowGraph({ graph, nodes })` also checks every node's configuration). They moved from `@checkstack/voice-common` to `@checkstack/voice-backend-api`. The pure graph edits (`newFlowNode`, `replaceNode`, `outlineOrder`, `autoLayout`, ...) and `outputPortsOf` take a `FlowNodeCatalog`.
  - `PlaceCallArgs` (a provider's `placeCall`) gains `flowNodes` and `VoiceProviderHost` gains `flowNodes`: hand it to `interpretCall`. `CompiledFlowNode` is `{ id, type, routes, endPorts, compose?, ...the node type's fields }`. A listen node is read with `isCompiledListenNode`.
  - `ScriptLine.kind` is the verb the node type chose ("Says", "Asks") instead of a closed enum.

  Migration `0007_qualify_flow_node_types` rewrites the unqualified node type ids (`say` to `voice.say`, and so on) of every stored flow (`call_flows.graph`) and every stored call (`call_records.compiled_flow`); it is idempotent and leaves a node of any other type untouched. A saved flow that uses a node type whose plugin was uninstalled keeps the node (the editor and the validator report it, and saving is refused), and a call that would use it speaks the built-in default flow instead of failing.

- fe5dedc: People may speak while a phone call thinks or talks. Words added before the
  answer join the turn and the assistant is asked once with everything, actions
  wait until the caller is quiet, and callers can speak over answers and
  questions (new "Let callers interrupt" switch, on by default). The call never
  acts on the echo of its own words.

  `VoiceProviderHost` gained `bargeIn`, `CallResponder.respond` takes an optional
  `signal`, `PlaceCallArgs` has an optional `bargeIn`, and the `speech` event may
  carry `matchText` and `turn`.

- fe5dedc: Add the direct-SIP voice provider.

  `@checkstack/voice-sip-backend` dials over a SIP trunk itself (UDP or TCP, optional REGISTER, MD5 and SHA-256 digest, CANCEL on no answer, BYE both ways, re-INVITE and OPTIONS handling), streams TTS audio as paced G.711 (PCMU or PCMA) over RTP with symmetric-RTP latching, and recognises keypad presses from RFC 4733 telephone-event and SIP INFO, with barge-in. It implements `VoiceProvider` and runs the call flow in-process through the voice platform's interpreter, reporting `ringing`, `answered`, `digits`, `timeout`, `busy`, `no_answer`, `failed` and `completed` events. `test()` probes the trunk with SIP OPTIONS or places a short test call.

  `@checkstack/test-utils-backend` gains an `asterisk` protocol-test service (`itServices.asterisk`) used for the real-protocol SIP tests.

- fe5dedc: Voice calls understand spoken answers and can have the assistant write what they say.

  Contract changes inside the unreleased voice packages (nothing published breaks): `VoiceProvider.placeCall` now also receives `stt` (speech to text) and `assistant` (decides what a transcript means); `CallConversationEngine` gained `isAvailable()` and `respond` takes the step's `prompt` and `maxWords` and no longer returns a `goto` target; the `speech` call event can carry the assistant's `reply`; `VoiceProviderHost` gained `respond` (for webhook providers); `getVoiceStatus` returns a `speech` block.

  - **Speech to text**: a built-in whisper.cpp engine (subprocess, English models). The model is not in the image: an administrator clicks **Enable speech recognition** in Settings > Organization > Voice calls, and Checkstack downloads the pinned model into the data volume (`CHECKSTACK_DATA_DIR/voice/models`) from its official source and verifies its SHA-256 (a mismatch is deleted and reported). Status: not installed, downloading with progress, ready, or failed with the reason. Transcription runs off the request path with bounded concurrency and a timeout. A missing binary or model is a clear configuration state: `listen` steps fall back to key presses and nothing crashes. The runtime images (`Dockerfile`, `Dockerfile.satellite`) now install `espeak-ng` and `whisper.cpp` (together about 114 MB, measured on linux/arm64).
  - **SIP listen**: a `listen` step records the caller after the prompt with energy-based end-of-speech detection (silence hangover, the step's maximum length, a pre-roll), decodes G.711, transcribes and reports a `speech` event; key presses still win.
  - **Assistant in calls** (`ai-backend` contributes the `CallConversationEngine`): assistant-written `say` steps and `listen` steps in assistant mode. It acts as the person called, with read-only tools of operational plugins only, the usual result redaction, plain-speech output within a word limit and a latency budget. A transcript can only select one of the step's own actions or get a short spoken answer; it is untrusted input. Without an AI connection the engine reports itself unavailable and calls use their fallbacks.
  - **Builder**: "Preview with a recent problem" for assistant-written steps (shows the composed text and marks the fallback), phrase hints and an assistant mode switch with explanations on listen steps, and a Speech recognition section on the settings page.

  State and scale: the choice of speech model is shared platform config and every pod keeps and fetches its own copy of the file (see the closeout changeset); transcription concurrency is bounded per pod because it bounds that process's CPU; everything the assistant decides is carried in the call events, so any pod replays the same outcome.

- fe5dedc: Voice calls: AI cost controls, a choice of speech model, time budgets per step and multi-pod speech.

  Contract changes inside the unreleased voice packages (nothing published breaks): `CallConversationEngine.isAvailable({ connectionId })`, `compose` and `respond` take the chosen `connectionId`, and the engine gained `listConnections()`; `SpeechTranscriber.transcribe` takes an optional `timeoutMs`; compiled `listen` steps carry `transcribeSeconds` and `assistantSeconds`, compiled assistant `say` steps carry `budgetSeconds` (defaults keep an older compiled call readable); `getSpeechRecognition` returns a list of `models` with `selectedModelId`, `cpuCount` and a per-model `recommended` flag instead of one `model`; new RPCs `removeSpeechModel`, `getAssistantSettings` and `setAssistantSettings`; `previewAssistantText` accepts the step's `budgetSeconds`. A page with `callFlowId` now plays that flow.

  - **AI connection for calls**: a new setting, Settings > Organization > Voice calls > Assistant, picks the one AI connection that assistant-written speech and assistant-mode listen steps use. Calls no longer take "the first connection": with none chosen (or a deleted one) the assistant is off and calls speak their fixed texts.
  - **Spend caps and tool budgets**: calls are metered like chat, for the person called. The connection's per-user spend cap is enforced before each request and the tokens of every finished model step (also of a run cut off by a time budget) are written to the shared `ai_spend` ledger; the per-user tool budget is checked before the run and before every tool call, and a breach ends the run; one request writes at most 400 output tokens per step. The three limits are required dependencies of the call assistant.
  - **A plain "yes" no longer costs an AI request on Twilio**: the Twilio webhook asked the assistant about every spoken answer; it now matches the step's phrases first, like every provider (`understandSpeech`).
  - **Speech models**: `whisper-base.en` (148 MB, about 3 times faster, for servers with 1 or 2 cores) next to `whisper-small.en` (488 MB), both pinned by commit and SHA-256; the settings page recommends one for the server's CPU count, can switch between them and has **Remove the model**. Measured latencies are in the voice platform developer guide.
  - **Time budgets per step**: `budgetSeconds` for assistant-written speech (default 4 s), `transcribeSeconds` (default 10 s, was a fixed 25 s) and `assistantSeconds` (default 6 s) for listen steps, editable in the builder; the preview is held to the step's budget.
  - **Several pods**: the chosen model is shared platform config; each pod keeps its own copy of the file, downloads it by itself when it lacks it (also a pod that joins later, a failed attempt is retried after 5 minutes) and deletes the files of a model nobody chose. A shared volume needs no change. State and scale: the file and the progress of a download are pod-local by design (the file is what the pod's whisper process opens), the decision is shared, so a call on any pod transcribes once that pod has its copy.
  - Form hints for the SIP and Twilio provider settings (durations with units, labelled choices).

- fe5dedc: Speech provider library for voice calls. Install a local engine (Flite, espeak-ng, whisper.cpp models), connect an OpenAI-compatible speech server or OpenAI, or use Twilio's own speech, with per-server requirement checks, install progress, license acknowledgement and per-locale defaults. Installing writes shared desired state; every app pod reconciles its own data volume, one pod downloads each file (database lease) and shares it through the storage platform, and call jobs run only on pods whose speech engines are ready.

  BREAKING CHANGES:

  - espeak-ng (GPL-3.0) is no longer installed in the Docker image; it is an install-on-request library entry. whisper.cpp is built from the pinned MIT source instead of the Alpine package (which pulled GPL codecs into the image). No text-to-speech engine is available until an administrator installs one from Settings, Voice calls, Speech providers.
  - `createSpeechModelStore` takes `fetchVerified` (the outbound network service) instead of `fetchFn`; model downloads use mirrors, proxy and trusted CAs.
  - The `getSpeechRecognition`, `enableSpeechRecognition` and `removeSpeechModel` RPCs stay; new RPCs `getSpeechLibrary`, `installSpeechEntry`, `uninstallSpeechEntry`, `configureSpeechServer`, `testSpeechServer`, `setSpeechDefaults`.
  - New tables `speech_installs`, `speech_pod_installs`, `speech_download_leases` (new migration, append-only).
  - `VoiceProvider.usesPlatformSpeech` marks providers that speak and listen through the platform's engines.

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Saved secrets of phone providers and speech servers stay at their address.

  - When you change the address a saved password or API key is sent to, Checkstack asks for it again, unless you may use secrets. Naming another saved secret needs that right too.
  - Secrets that the platform manages for itself cannot be named in any settings.

  `assertSettingsSecretUse` in `@checkstack/secrets-backend-api` makes this check for any plugin with connection settings.

- fe5dedc: Harden calls over a SIP trunk.

  - Audio and key presses are accepted only from the trunk and from the address the trunk names for the call. A trunk with a separate media server has to name that server's public address. It may be given as a host name.
  - A call whose trunk answers with an invalid audio port ends as failed and no longer affects other calls. The same goes for a message over TCP that cannot be handled.

- fe5dedc: Phone calls sound right at the start and while Checkstack thinks.

  - A SIP call starts speaking 1.2 seconds after the phone is answered instead of 0.2, so the first words are not lost. It lets a greeting finish, for at most 3 seconds. Twilio calls start with a pause of 1 second.
  - The sound while thinking no longer stutters or freezes. The natural voices synthesize on a thread of their own and SIP audio is sent from another, so speech synthesis cannot delay the audio or the rest of the server.
  - The sound no longer appears as a short blip and fades out more gently.
  - `assertSpeaksAfterPickup` now allows 2 seconds of silence after the answer instead of 1.
  - The docs index reflects the new timing of calls.

- bbd7a96: Phone calls cope with people talking near the phone. A turn is held open for at
  most about 6 seconds after the caller's first words, voices much quieter than
  the caller neither extend, interrupt nor join an answer, and after a turn that
  ran into the limit or two false interruptions the call stops reacting to voice
  while it thinks or talks. A step not understood twice in a row names its keys.
  Waiting phrases are neutral and are said only when an answer takes about 1.8
  seconds. Ringing and answered are stored in order without holding the call up.
  Words heard while the call waits or talks are no longer cut to their last 0.3
  seconds for speech engines that transcribe whole recordings.
  The documentation index reflects the new call pages.
- fe5dedc: Integration fixes after the extensibility contract work: saved voice provider settings (`provider.<id>`, `active-provider`) are renamed to their plugin-qualified ids on start instead of in a plugin SQL migration (a plugin migration cannot reach the platform config table, so the voice migration failed on every database), the SIP and Twilio provider configs declare their bounds and descriptions, the Vault stored config declares its option labels, the GitHub and GitLab provider types contribute from `init`, and the contract packages declare the dependencies their sources import.
- fe5dedc: SIP calls carry audio over IPv6, and key presses are recognized with either telephone-event payload type.
- fe5dedc: The longest SIP call is now 12 minutes, because calls were already ended after 15. A longer stored value is shortened on upgrade.
- fe5dedc: A phone call confirms an acknowledgement only after it was stored. A failed store is retried, and otherwise the call says that the alert is still open.
- fe5dedc: User-facing text uses American English throughout (canceled, color, behavior, labeled, catalog). Stored status values keep their spelling.
- fe5dedc: Second plain-language and layout pass: the call flow list names the owning team ("Team: Payments", "Default for Payments") and wraps long names, a call step that loops back to itself reads "Repeats this step" instead of drawing a box around the card, flow editor units sit beside their fields, the problem list is a card and the language switch is labelled, the On-call pages empty state offers to set up an escalation policy (the page and its menu entry are now "On-call pages"), skill chips say "Built-in" and what a skill is used by, the assistant's example prompts wrap on phones, the automation event data scrolls instead of clipping, and the Artifacts state filter matches the Runs filter.

  The voice provider settings view now lists which secret fields hold a stored value (`storedSecretFields`), so a fresh SIP provider no longer claims a password is already stored. The notifications inbox shows unread conversations next to the total, styles its action links as links and no longer paints the delete button red on every card.

- fe5dedc: Plain-language pass over automation, integrations, notifications, the assistant, on-call and voice, from the pre-release visual QA.

  - Phone providers (SIP, Twilio) and the OpenAI-compatible connection are grouped into sections with plain labels and help; protocol fields sit under "Advanced". Settings validation messages are plain sentences.
  - Notification channel setup shows the real Acknowledge button address with a Copy button instead of a plugin-id placeholder. Failed sends use one shared wording (`egressErrorText`), so a DNS or connection failure never reaches a person as `getaddrinfo ENOTFOUND`.
  - Email: the SMTP username is a plain field instead of a masked secret. A data migration (version 3) decrypts the stored username; nothing is lost. `@checkstack/backend-api` exports `withDecryptedField` for such migrations.
  - Automation run detail: readable timestamps, no `trigger.payload` or step-id jargon, a breadcrumb that names the automation. Editor summaries read as sentences.
  - On-call: unified timeline order and time format, readable time zones, clearer escalation labels, the page notification says "View on-call page" and never falls back to a raw system id.
  - Voice: call script preview describes steps in words, "step" replaces "node", settings sections are reachable through tabs.
  - Assistant: labeled change mode, a "Connect an AI provider" action when no connection exists, "Assistant skills" title.
  - American English throughout ("canceled", "organization", "behavior").

- fe5dedc: Declare the plugin's display `title` in its plugin metadata and give every registered definition a human name, as the platform now requires. Also regenerates the docs index with the new "Display names for ids" developer guide page.
- fe5dedc: Spoken answers of the call assistant are said to their end. Before, everything after 45 words was left out, often the
  answer to the second half of a question. When a very long answer is still shortened, the call's details say what was
  left out.

  The assistant no longer names a clock time while the time zone of the person is not known. Such an answer is asked for
  again and says how long ago something happened. It also keeps the start of the problem apart from how long the whole
  system has been degraded.

  German refusals and changes of mind are understood: "ich übernehme das nicht" or "ich übernehme das, ach nein, geben
  Sie es weiter" no longer acknowledges the alert. Only a short, plain answer is taken by its phrase alone; a longer one
  is decided by the assistant, when the flow uses it.

  Answers come faster with models that used to write their answer as plain text first, because the first request already
  requires a proper one. A test call no longer mixes sample data the flow never mentions into the assistant's answers.

- fe5dedc: The settings of voice calls stand in the order you set them up: Phone provider, Call flows, Voices, Pronunciations, Assistant. Call flows are a table, and a card on a phone, so a long name no longer breaks in the middle of a word. The "Install a voice" step stands on the same page as the choice of the phone provider, and every text that sends you to another setting is a link.

  A card under Voices starts with the languages, how it sounds, the size and where it runs. Requirements, cost, privacy, licenses and the files for an installation without internet access are under "Details". The defaults appear once something is installed.

  The call flow editor speaks of steps and answers. A step is called by its title and by what it says, never by its id, and the field for that id is gone. Problems read like `"Press 9" of Ask for a key has no next step`. Texts show "system name" instead of a placeholder in braces, a new step does not open with a list of errors, and the buttons that add a step fit on one line.

  A test call says how it ended in words. An entry of the speech library can name how it sounds with the optional field `quality`.

  BREAKING CHANGES:

  - `renameNodeId` left `@checkstack/voice-common`: ids of steps are not edited any more.
  - `formatBytes`, `formatMegabytes` and `sizeText` left `@checkstack/voice-common`: use `formatBytes` of `@checkstack/ui`.
  - `nodeTitle` answers "Unknown step" for a type that is not installed, not the id of the type. For the name a person reads use `flowStepName`.

- fe5dedc: Calls on which Checkstack speaks no longer start with several seconds of silence. Everything a call can say is prepared first and the phone is dialed once it is ready. Fixed sentences are stored and prepared only once, with every voice including your own speech server, until their text, the voice or a pronunciation changes, so only the part about the alert takes time. Texts the assistant writes are finished before the call too; only its answers to what the person says are created during the call. A call waits 15 seconds at most; if its first sentence is still not ready at pickup, a short fixed line is heard first. The sentence a caller is waiting for has priority over speech prepared ahead. Provider authors can check for silence after pickup with `assertSpeaksAfterPickup` from `@checkstack/voice-backend-api/testing`.
- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [bbd7a96]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [bbd7a96]
- Updated dependencies [b70153d]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [bbd7a96]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [b70153d]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/voice-common@1.0.0
  - @checkstack/voice-backend-api@1.0.0
