# @checkstack/voice-common

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/frontend-api@1.0.1
  - @checkstack/notification-common@2.0.1
  - @checkstack/problems-common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Call flows have a language: English or German. A call speaks and listens in the language of the flow it runs, and every text of a flow is written in it. **New call flow** can start from the alert call in German, and the editor says when a German voice or a speech model is missing. Existing flows stay English and say what they said before.

  The **Language** setting of the phone channel is gone (a stored value is ignored).

  The interpreter's own sentences ("Sorry, I can't answer that.", "Anything else?") are spoken in German in a
  German flow, and the call assistant never says a German sentence that claims it acknowledged, escalated or
  changed something.

  BREAKING CHANGES:

  - `SUPPORTED_LOCALES` is removed from `@checkstack/voice-common`. Use `FLOW_LANGUAGES`.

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

- fe5dedc: @checkstack/voice-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `COLUMN_WIDTH`, `DEFAULT_CALL_FLOW_NAME`, `INSTALL_VOICE_MESSAGE`, `PORT_DONE`, `VOICE_VARIABLE_NAMES`, `baseLanguage`, `edgeKey`, `edgeTargetOf`, `extractVariables`, `hasUnbalancedBraces`, `isCompiledKeypressNode`, `isPermissiveLicense`, `isRestrictiveLicense`, `languageTagsOf`, `languagesMatch`, `normalizeSpeech`, `pruneGraph`, `resolvePorts`, `sanitizeSpokenValue`, `uniqueNodeId`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

- fe5dedc: Speech engine and voice languages are now structured and filterable. A library entry's `languages` is no longer free text: it is `{ kind: "tags", tags: ["en-US", "en-GB"] }`, `{ kind: "many", count?, tags }` or `{ kind: "depends" }` with BCP-47 tags, and a voice may carry a `language` tag. The speech library page names the languages with `Intl.DisplayNames` in the viewer's language, has a **Language** filter, and groups the voices of a model by dialect.

  Kokoro gains four British English voices (Emma, Isabella, George, Fable), phonemized with the British dictionary, and an install variant **Multilingual** with Spanish, French, Italian, Brazilian Portuguese and Hindi voices. The variant installs the eSpeak NG entry (GPL-3.0, downloaded on request from Alpine, run as a separate process, never vendored) after the license is acknowledged. Library variants can now be a set of files, carry their own languages and notice, and require other entries; a voice names the file that holds it and is offered only while that file is installed. Voice previews speak a sample in the voice's language. eSpeak lists the languages it names, so the filter can find it.

  The Multilingual voices were checked by synthesizing a test text per language with the real model and transcribing it with a multilingual Whisper model: eSpeak NG's phonemes are mapped to Kokoro's symbols with the same replacement table as the reference pipeline (misaki), and symbols the model's vocabulary lacks are dropped. The language filter also finds a language that only another variant offers (for example Spanish on Kokoro) and points to that variant. The eSpeak entry is named "eSpeak NG", and the per-language default engine is picked from a language list instead of typing a locale.

  BREAKING CHANGES:

  - `SpeechLibraryEntryMeta.languages` changes from `string[]` to the structured value above. Library entries of your own must pass tags (`languages: { kind: "tags", tags: ["en"] }`) instead of display text. Entry metadata is never stored, so no data migration is needed.

- fe5dedc: Speech library: whisper models use the one library mechanism, the init-container prefetch runs the platform's own code, files can be uploaded for air-gapped installs, and whisper-cli is portable and fast.

  BREAKING CHANGES:

  - The RPCs `getSpeechRecognition`, `enableSpeechRecognition` and `removeSpeechModel` and their schemas (`SpeechRecognitionSettings`, `SpeechModelInfo`, `SpeechInstances`, ...) are removed. Install, switch and uninstall a whisper model with `installSpeechEntry({ entryId: "whisper-cpp", variantId })` and `uninstallSpeechEntry`; the model state is the ordinary per-server state of the `whisper-cpp` entry.
  - `installSpeechEntry` input `modelId` is renamed `variantId`.
  - `SpeechLibraryEntry` gains `variants` (installs exactly one of several artifacts); `SpeechLibraryEntryStatus` gains `variants`, `files` and `engineProblem`.
  - The old model store, its `speech-model.selected` config row, the `speech-pod.<pod>` report rows and the `<dataDir>/voice/models` folder are gone. Existing installs keep working: at the first start the selected model is imported as an install row (`speech_installs`), and a model file already on a server's disk is re-hashed and kept, so it is not downloaded again.
  - `bun run core/voice-backend/src/library/prefetch.ts` is replaced by `bun run core/voice-speech-prefetch/src/main.ts`, which needs `DATABASE_URL` (and `ENCRYPTION_MASTER_KEY`) like the app.

  What is new:

  - **Upload for air-gapped installs**: "Install without internet access" on a library card lists the pinned files; each upload is streamed (`PUT /api/voice/speech-upload/<entry>/<sha256>`) into the shared `voice-speech` storage, checked against the pinned SHA-256 and size (a mismatch stores nothing) and then installed by every server with no network. Needs large-file storage (the page points to Settings > Storage) and the voice provider manage rule.
  - **Prefetch uses the real platform code**: the init-container command runs the app's reconciler with the saved outbound network settings (mirror rules, proxy, trusted certificates), the shared storage and the database lease, for every installed entry including whisper models.
  - **Download lease fix**: the lease compared its `timestamp without time zone` expiry with SQL `now()`, so on a server not on UTC a fresh lease looked expired and two pods could download the same file. It now binds the instant. Integration test against Postgres in `Europe/Berlin` and a repo guard against `now()` comparisons.
  - **whisper-cli performance**: built with runtime CPU feature dispatch (`GGML_BACKEND_DL` + `GGML_CPU_ALL_VARIANTS`) instead of a baseline-only build: about 25 to 35 percent faster on arm64, portable to old CPUs.
  - **Platform**: `registerHttpHandler(handler, path, { maxBodyBytes })` lets one route accept a large streamed body (every other route keeps the default, host ceiling `CHECKSTACK_MAX_UPLOAD_BYTES`, default 2 GiB); `decryptConfigSecrets` is shared by the config service and headless readers; `createHeadlessStorageService` builds the storage service outside the plugin host.

  State and scale: the desired state (`speech_installs`), per-pod status and the lease are Postgres rows; the model file is per pod by design (the file whisper opens), "ready" is derived from the verified file on that pod, and with large-file storage it is downloaded once and shared.

- fe5dedc: The settings of voice calls stand in the order you set them up: Phone provider, Call flows, Voices, Pronunciations, Assistant. Call flows are a table, and a card on a phone, so a long name no longer breaks in the middle of a word. The "Install a voice" step stands on the same page as the choice of the phone provider, and every text that sends you to another setting is a link.

  A card under Voices starts with the languages, how it sounds, the size and where it runs. Requirements, cost, privacy, licenses and the files for an installation without internet access are under "Details". The defaults appear once something is installed.

  The call flow editor speaks of steps and answers. A step is called by its title and by what it says, never by its id, and the field for that id is gone. Problems read like `"Press 9" of Ask for a key has no next step`. Texts show "system name" instead of a placeholder in braces, a new step does not open with a list of errors, and the buttons that add a step fit on one line.

  A test call says how it ended in words. An entry of the speech library can name how it sounds with the optional field `quality`.

  BREAKING CHANGES:

  - `renameNodeId` left `@checkstack/voice-common`: ids of steps are not edited any more.
  - `formatBytes`, `formatMegabytes` and `sizeText` left `@checkstack/voice-common`: use `formatBytes` of `@checkstack/ui`.
  - `nodeTitle` answers "Unknown step" for a type that is not installed, not the id of the type. For the name a person reads use `flowStepName`.

- fe5dedc: Pressing a key in an on-call phone call can now send the page on, and the outcome cards of a call flow are real end cards. `voice.action` has three variants shown as distinct cards: **Acknowledge** (takes the page), **Escalate** (new: moves the page to its next escalation level right away; at the last level the policy's usual end applies, repeat or expire; people still reached at the earlier level can still acknowledge) and **Decline** (only recorded; the level's timer decides, exactly as before). Behaviour is the meaning of the card, never a setting of it. The outcome cards are terminal: they have no `done` output and end the call after their confirmation text. The built-in default flow now reads "Press 1 to acknowledge, press 2 to escalate to the next person, press 9 to repeat", with 2 leading to Escalate and no answer to Hang up; flows already stored are not replaced.

  Oncall records "declined on a phone call" and "asked to escalate on a phone call" on the page timeline and shows "Escalated to level 2: Name asked on a phone call". Simultaneous Escalate presses on any pods escalate exactly once (one conditional update claims the page's timer). New hook `oncall.page.declined` and automation trigger "Page declined"; `oncall.page.escalated` gains an optional `reason` (`timeout` or `requested`); the call outcome `escalate` is new on `voice.call.finished`. The migrations add `page_events.notification_id` (nullable, unique per event type) so a call maps back to its page, and rewrite stored call flows (see below).

  BREAKING CHANGES:

  - `voice.action` no longer has a `done` output (`VOICE_NODE_PORTS.action` is empty, `PORT_DONE` is unused) and `ActionKind` gains `escalate`; `CALL_OUTCOMES` and `PAGE_EVENT_TYPES` gain `escalate`, `declined` and `escalate_requested` (exhaustive switches need new cases).
  - Migration `0009_outcome_cards_terminal` converts stored flows: Say cards and a Hang up that followed an outcome card are folded into its confirmation text and removed, which is exact for fixed texts reached only from there. An outcome card that led on to a question, a Pause, an assistant-written Say or a Say shared with other outputs now ends the call after its own confirmation (the decision is unchanged; a notice names the flow).

- fe5dedc: A call now ends only at a Hang up node (or an outcome card), never through a setting on an output. In the editor, "Hang up here" is replaced by "Add hang up node here" (picker) and "Add hang up node" (canvas), which create a Hang up node and connect the output to it; several outputs can share one Hang up node. Migration `0008_hangup_nodes_for_end_ports` converts every stored flow: each end port becomes an edge to one shared, silent Hang up node and `endPorts` is dropped (idempotent). The default flow gains a Hang up node. An unconnected output still ends a call at run time as a safety net for stored calls; a call that used to end at "No answer" now records the outcome `hangup` (it was `timeout`).

  BREAKING CHANGES:

  - `endPorts` is removed from flow nodes and from compiled flow nodes: connect the output to a Hang up node instead.
  - `endAt` is removed from `@checkstack/voice-common`: use `connect` to a Hang up node (the editor's `applyDestination` with the `hangup` choice does it).
  - `destinationOf` no longer returns `"end"`: an output leads to a node id or is not connected (`undefined`).
  - The validator reports an unconnected output as an error whose message tells you to connect it to a Hang up node.

- fe5dedc: Speech provider library for voice calls. Install a local engine (Flite, espeak-ng, whisper.cpp models), connect an OpenAI-compatible speech server or OpenAI, or use Twilio's own speech, with per-server requirement checks, install progress, license acknowledgement and per-locale defaults. Installing writes shared desired state; every app pod reconciles its own data volume, one pod downloads each file (database lease) and shares it through the storage platform, and call jobs run only on pods whose speech engines are ready.

  BREAKING CHANGES:

  - espeak-ng (GPL-3.0) is no longer installed in the Docker image; it is an install-on-request library entry. whisper.cpp is built from the pinned MIT source instead of the Alpine package (which pulled GPL codecs into the image). No text-to-speech engine is available until an administrator installs one from Settings, Voice calls, Speech providers.
  - `createSpeechModelStore` takes `fetchVerified` (the outbound network service) instead of `fetchFn`; model downloads use mirrors, proxy and trusted CAs.
  - The `getSpeechRecognition`, `enableSpeechRecognition` and `removeSpeechModel` RPCs stay; new RPCs `getSpeechLibrary`, `installSpeechEntry`, `uninstallSpeechEntry`, `configureSpeechServer`, `testSpeechServer`, `setSpeechDefaults`.
  - New tables `speech_installs`, `speech_pod_installs`, `speech_download_leases` (new migration, append-only).
  - `VoiceProvider.usesPlatformSpeech` marks providers that speak and listen through the platform's engines.

- fe5dedc: A plugin can show its own logo without a core edit (H12).

  BREAKING CHANGES:

  - New `PluginIcon = IconName | { svg: string } | { url: string }`, `pluginIconSchema`, `sanitizeSvg({ svg })` and `isAllowedIconUrl({ url })` in `@checkstack/common`. `RegistryDefinition.icon`, `registryMetaDtoSchema.icon` and every registry, strategy, provider, kind, flow-node, problem-kind, AI tool and automation outcome `icon` field widen from the closed lucide/brand name (or a bare string) to `PluginIcon`; code that read these fields as an icon NAME must handle `{ svg }` / `{ url }` (render with `DynamicIcon`).
  - `DynamicIcon` (`@checkstack/ui`) now takes a `PluginIcon`; `{ svg }` is sanitized and rendered inline, `{ url }` as an `<img>`. `ActionCard`, `ConnectorTypePicker`, `ProviderCard` and `ProviderTypeIcon` icon props are `PluginIcon`.
  - The wire schema of the affected `icon` fields changed from a string to a string-or-object union; `api-snapshots` were regenerated with `--accept-breaking` (RC phase).

- fe5dedc: Slot contracts are frozen for 1.0: slots live in the owning `*-common` package, ordering has one vocabulary, authoring helpers mint ids one way, and options resolvers return pages.

  BREAKING CHANGES:

  - `HealthCheckDiagramSlot`, `HealthCheckDiagramSlotContext`, `TypedAggregatedBucket`, `createDiagramExtensionFactory` and `diagramMatchesStrategy` moved from `@checkstack/healthcheck-frontend` to `@checkstack/healthcheck-common` (no re-export).
  - `SubjectKindSlot`, `SubjectKindMetadata`, `SubjectKindRenderer`, `FollowDetailsSlot`, `followDetails`, `FollowDetailsMetadata` and `FollowDetailsComponent` moved from `@checkstack/notification-frontend` to `@checkstack/notification-common`. `SubjectKindRenderer.label` is `Text`, its `icon` is a component taking `className`.
  - `TeamDetailSectionsSlot`, `TeamDetailSectionContext`, `SignInMethodSlot` and `SignInMethodContext` moved from `@checkstack/auth-frontend` to `@checkstack/auth-common`.
  - Ordering: `priority` is `order` (lower first) in every slot metadata type (`SlotOrdering`); `rank` is `precedence` (higher wins) in `ResultViewerSlot` metadata; `SystemActionMetadata.priority` is split into `order` (menu position) and `precedence` (primary candidate, higher wins). Every metadata type now extends `SlotOrdering`.
  - `defineStatusWidgetRenderer`, `defineStatusWidgetEditorPart`, `defineDashboardDataSource`, `defineDashboardVisualization`, `defineProblemEvidenceRenderer` and `defineFlowNodeEditor` take `scope: extensionScope(pluginMetadata)` (a local id; the scope prefixes it with the plugin id) instead of `pluginMetadata` / a full id / positional arguments. `defineProblemEvidenceRenderer({ scope, kind, component })` mints `<pluginId>.problem-evidence.<kindId>` (it was `problems.evidence.<kindId>`).
  - `StatusWidgetManageLink.label` and `DashboardVisualizationMetadata.newPanelTitle` are `Text`.
  - Options resolvers return `OptionsPage` (`{ items, nextCursor?, truncated? }`) and receive `query`, `cursor`, `limit` and `signal`; the `@checkstack/ui` `OptionsResolver` takes an optional request and may return an array or a page. Pickers search on the server for a partial list and offer "Load more".

### Minor Changes

- fe5dedc: With a phone provider that brings its own voice, such as Twilio, the test call works and the settings no longer say that calls have no voice.

  `getVoiceStatus` returns `activeProviderUsesPlatformSpeech`.

- bbd7a96: Phone calls answer faster and behave better in conversation. The call assistant asks the model for no hidden reasoning (falling back to what the server accepts), "please hang up" and similar now end the call without acknowledging anything, an answer the model was unsure about is still said, and remarks get a short natural reply. A test call can be about a real problem, like the try-out. Turn details show reasoning tokens.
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

- fe5dedc: The phone call assistant answers faster and tells the right time.

  - It reads the situation of the system, the problem and who is on call before it answers, so most questions take one model request. A read tool takes part by declaring `callAssistantFacts` in its `ai` metadata.
  - It is told the current time, and lookup results say how long ago something happened and the local time of the person called. Set your time zone in the phone channel settings.
  - It no longer adds "Anything else?" to an answer that ends with a question, and it says statuses in natural words.
  - A notification can carry `references` and a `timeZone` for channels that look things up.

- fe5dedc: The phone assistant answers reliably with models that think before they answer, and sounds more natural.

  - The model now hands over its answer with a tool call, so its thinking is never read to the person or taken as a decision. A model or server that does not call it is asked once more, and narration is never spoken.
  - It answers normal questions like a colleague (what else is affected, who else is on call, what an error means, what to check first, small talk), says general knowledge as such, asks back when unclear, and looks things up without an extra step. A read tool can set `callAssistantFirst` for that. Answers may be 45 words long, and a step answers up to 30 questions.
  - "Anything else?" is said once per call. A technical failure is no longer announced as "I don't have an answer"; "I did not understand" and "something went wrong" are different sentences.
  - Every assistant turn keeps details: model, requests, HTTP status and the provider's own message, lookups, what the model wrote and why it was not spoken. Only the person called can read them.
  - New "Try the conversation" in the call flow builder and `voice.tryConversation`, which run a listen step's conversation without a phone call.
  - A reply may use up to 1500 tokens instead of 400.
  - The builder's preview writes in the flow's language instead of always in English.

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
- b70153d: A phone call no longer acknowledges an alert by mistake. A spoken answer takes
  an alert only when the words plainly say so: a refusal or indifference leaves it
  open, a request to hang up ends the call, and anything unclear gets the one
  question "Shall I mark the alert as taken?". Hanging up is understood in natural
  wording in English and German.

  Calls also answer faster and more to the point: the lookups start while the
  phone rings, a slow lookup is reused instead of repeated, a turn has at most two
  rounds of lookups, days are worded in the person's time zone, and the assistant
  answers only what was asked.

  Conversation engines may implement the new optional `prepare` method to read
  ahead for a call. The docs index reflects the updated call flow and voice pages.

- fe5dedc: Speech recognition follows the container's CPU quota and reports the state of every instance.

  - Whisper's thread count and the recommended model use the CPUs the container may use (cgroup v2 `cpu.max`, cgroup v1 `cpu.cfs_quota_us` over `cpu.cfs_period_us`, rounded down, at least 1, never above the host's cores) instead of `navigator.hardwareConcurrency`, which reports the node's cores. A pod limited to 2 CPUs on a big node now recommends `base.en`.
  - `getSpeechRecognition` returns `instances` (`total`, `ready`, `downloading`, `failed`, `notInstalled` and the list). Each pod writes a report of the chosen model's state on its own volume to shared platform config (`speech-pod.<pod id>`: at startup, on every settings read and on a 30 second heartbeat); a report older than 90 seconds belongs to a pod that is gone and is deleted by the reader. The settings page shows "Ready on 2 of 3 instances" and what the others are doing.

  State and scale: the per-pod reports live in the shared platform config table, so every pod answers with the same aggregate. The pod's own id is the only pod-local value.

  No breaking changes: `instances` is a new field on the output of `getSpeechRecognition`.

- fe5dedc: Finished phone calls are now deleted after 90 days. Change the time under Settings, Voice calls, Call history.
- fe5dedc: Everything an installed plugin names belongs to its own namespace. The ids built-in plugins stored before this rule (`memory`, `bullmq`, `redis`, the speech library entries) stay valid as they are, so no stored setting changes.

  BREAKING CHANGES:

  - Services have one owner. A plugin cannot provide a service of the platform or of another plugin, and the services and extension points of a plugin that does not ship with the platform start with its plugin id.
  - Queue and cache backends, speech library entries and AI script contexts of such a plugin are `<pluginId>.<id>`.
  - A plugin emits only hooks that start with its own plugin id, plus the shared `core.resource.*` events.
  - A top-level HTTP segment (`registerHttpHandler({ mount })`) starts with `<pluginId>-`.
  - `createOwnedRegistry`: the new id mode `"legacy"` keeps the bare ids of built-in plugins, and `"global"` requires `notNamespaced`.

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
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

- fe5dedc: Add TinyASR speech recognition for phone calls in 75 languages, and recognize answers while the caller speaks.

  - Add TinyASR language packs under Voices; each pack is installed and removed on its own. Where a pack for a call's language is installed, it is used unless you chose another engine for that language. Installations with Whisper do not change until a pack is added.
  - A finished answer ends after half a second of quiet instead of 0.9 seconds when the speech engine hears the end of a sentence.
  - Speech engines can now implement `openStream` and `prepare`, and speech library entries can declare `packs` and `gz` files.
  - The docs index now reflects the speech recognition pages.

- fe5dedc: Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

  `ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

  `bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

  BREAKING CHANGES:

  - `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
  - `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
  - ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
  - ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
  - ai-common: new `getToolTitles` RPC (`ai.chat.use`).

- fe5dedc: The speech library cards are easier to read. Engine names no longer break one letter per line on a phone (the title has its own row, the badges sit under it), sizes are real ("480 KB", "5 MB", "1.2 GB") and an unknown size says so instead of showing "1 MB", memory and disk use one unit (1.2 GB, not 1200 MB), strengths and limitations are bullet lists, and speed and licenses sit behind a "Speed and licenses" disclosure in plain words. "Only with" shows the call provider's name (new `onlyWithProviderName` on the library status), the recommended voice leads its group, and the "Both" badge reads "Speaks and listens".

  The intro and model picker copy of the speech library no longer talks about settings, checksums or SHA-256, and a connection's API key is picked from the stored secrets (with a "new secret" option) instead of typing a secret name.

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
- fe5dedc: Call-flow editor: connections are easy to read. They run at right angles around the cards (never through one), every connection has its own lane, and loops and repeats ("Press 9 to repeat", "Other key asks again") go around the outside, dashed. Each card has one input at the top left, apart from the output rows, and hovering or clicking a connection highlights it and its two ends. **Tidy up** (replaces "Auto layout", with **Undo tidy up**) arranges the cards left to right in layers, with the children of a card in the order of its outputs and room for the lanes; new flows start tidy. `autoLayout` in voice-common now takes optional measured card `heights`, and `NODE_CARD_WIDTH` and related layout constants are exported. The edge router is a pure module (`edge-routing.ts`) that can move to a shared package.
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

- fe5dedc: New voice platform: phone calls with a script people can change. Call flows (ordered say / ask-for-key / listen / pause / hang-up steps with English texts and a locale map ready for more languages), a pure call interpreter ("press 1 to acknowledge", invalid key and repeat limits, timeouts, spoken answers through a phrase matcher), assistant-written `say` steps with a required fallback, a validator (every jump exists, an acknowledge is reachable, only documented variables), team-scopable `voice.call-flow` access with a seeded global default flow, and the `VoiceProvider`, `TtsEngine`, `SpeechToTextEngine` and `CallConversationEngine` extension points. Includes a built-in espeak-ng text-to-speech engine with a shared-cache prompt cache, a `voice` notification strategy where an acknowledge key resolves the notification like a chat button, queue-based idempotent call placement with call records, a `fake` provider for tests and development, and the call builder in Settings > Organization > Voice calls with live validation, a script preview and a test call to your own number.

  The runtime images now install `espeak-ng`.

- fe5dedc: Voice calls: a text-to-speech engine must be installed or connected before a provider that speaks with Checkstack's engines (SIP) can be activated.

  Checkstack ships no speech engine, so there is no built-in voice. `setActiveProvider` is refused with "Install a text-to-speech engine in Settings > Voice > Speech library first" until an engine is Ready on at least one server or a speech server or cloud connection is saved (Twilio speaks through Twilio and needs none). Uninstalling the last working engine while such a provider is active is refused too (blocked, not just warned). The decision is one pure function shared by the backend and the UI (`evaluateSpeechReadiness`, `evaluateSpeechUninstall` in `@checkstack/voice-common`).

  The provider settings show a required "Install a voice" step before the activate button, which stays disabled with the reason: one click installs the recommended engine (Flite: robotic but small), with live per-server progress, failure reason and retry, and a link to the full library. `listProviders` now returns `usesPlatformSpeech` and `getSpeechLibrary` returns `recommendedVoiceId`.

  State and scale: the verdict is derived on every request from the shared speech library state (`speech_installs` and the per-pod rows in Postgres), so every pod returns the same answer.

- fe5dedc: Administrators can set how fast each voice speaks on phone calls, from 70 % to 130 %, under Voice calls > Voices or with `setSpeechSpeed`. The preview plays a speed before it is saved. Engines declare `TtsEngine.speedRange` and receive `SynthesizeArgs.speed`; a library entry or voice may declare a `defaultSpeed`, and an entry a `defaultSpeedByLanguage`.

  Built-in voices now start at their own speed, mostly 80 % or 90 % (German with Anna: 80 %), until you save another one. Fixed texts of call flows are prepared again at the new speed. No action is needed.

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

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: The assistant asks before it tests something or takes something away.

  - Tools that contact an address you did not configure, or that run code the assistant wrote, are no longer "reads" that run without a question: trying a health check draft, testing a connection, a sign-in method, a phone provider or a telemetry source, probing a URL and testing a script now show a card in approve mode. The assistant reads the outcome after you approve and continues with your question.
  - A health check test that uses a stored secret, runs a script or tries a change to a saved check always needs your yes, also in auto mode.
  - Changes that delete data, take access away or install code always need your yes, for example replacing a user's roles, shortening how long data is kept, installing a plugin or a script package, and replacing a secret's value. They are not available to unattended AI actions or to MCP connections limited to "Create and change".
  - Plugin authors can mark single inputs of a tool this way with `destructiveWhen` on the `ai` metadata, built with `whenInput` from `@checkstack/common`; `aiCallEffect` gives the effect of one call. `defineSettings` accepts an `effect` for its update tool.
  - An AI action in an automation no longer has the "Probe a URL" tool.

- fe5dedc: Phone calls about alerts are reported as they really ended, and more of them get through.

  - The delivery log and the timeline of an on-call alert show whether somebody picked up the phone, with the reason when nobody was reached. Before, a call counted as delivered as soon as it was queued.
  - A call that finds the line busy, or that the phone provider cannot place, is made again up to two times.
  - A call that was not needed anymore is described as such in the API: `getDeliveryAttempts` returns it as `success` with the reason in `errorMessage`.
  - A phone gets one call at a time. Several alerts for the same person are announced in one call instead of ringing one after the other.
  - A waiting call is not made when somebody already took care of the alert, or when it could not start within 15 minutes. The other alerts of that call still get theirs. A call whose job was lost is queued again.
  - An on-call alert uses the default call flow of the team that owns the system.

  For plugin authors: a notification channel may answer `pending: true` and report the outcome later through `deliveryReportServiceRef`; `DirectAcknowledgeService.isStillNeeded` and the optional `isStillNeeded` of an acknowledge action say whether an alert is still open; `NotificationPayload.teamId` names the responsible team; `voice.call.finished` carries `detail` and `willRetry`, and the status `not_needed` for a call that was not placed because the alert was already taken care of.

- fe5dedc: Fix optional phone provider settings that could not be removed.

  Emptying an optional field, such as the Twilio API key SID or the SIP public address, and saving now removes it. A blank password or token still keeps the saved one.

  The connection check of a phone provider that calls a number accepts only valid numbers, calls at most once every half minute per person, and is recorded like a test call.

- fe5dedc: Saved secrets of phone providers and speech servers stay at their address.

  - When you change the address a saved password or API key is sent to, Checkstack asks for it again, unless you may use secrets. Naming another saved secret needs that right too.
  - Secrets that the platform manages for itself cannot be named in any settings.

  `assertSettingsSecretUse` in `@checkstack/secrets-backend-api` makes this check for any plugin with connection settings.

- fe5dedc: Understand spoken answers in a call more carefully.

  "Do not acknowledge" no longer acknowledges an alert. An answer with a "not" in front of a phrase, or one that fits several answers, counts as not understood and the step asks again.

- fe5dedc: The waiting sound of a call is easier to hear on a phone: as loud as the voice, in the middle of the range a phone line carries, and without long quiet gaps. The docs index of the assistant includes the updated description.
- fe5dedc: The assistant's confirm cards name records instead of showing their ids. This covers every write tool: a missing record, or one you may not read, reads "Unknown <thing>". Incidents are named by reference and title, also in pickers and team grants.

  A plugin can declare `ai.names` on a write procedure for id fields the platform cannot name by itself.

- fe5dedc: Remove a stale `checkstack.engines` range (`^0.149.0`) that excluded Checkstack 1.0, so the package could not be published for the release candidate.
- fe5dedc: Config forms show the "A value is stored" state for secrets at any depth: in groups, list items, record entries and variants. The state follows a list item that moves, and disappears where saving a blank field would not keep the secret. A record of secrets is edited with one masked field per entry instead of a JSON editor. The AI confirmation card hides a secret in every variant of a config.
- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: A team's default call flow can be deleted, and deleting a team removes its call flows.
- fe5dedc: An update changes only the fields it receives.

  Changing one setting of a log, metric or trace stream, an SLO, an anomaly rule, a health-check assignment, a status page theme, the script sandbox policy and several other settings through the API, the assistant or a form could reset fields the caller had not sent to their defaults. Every update now leaves an omitted field as it is, at every depth. Stored data is unchanged.

  For plugin authors: `partialUpdate(schema)`, `mergePartialUpdate({ schema, current, update })` and `wholeValue(schema)` in `@checkstack/common` build and apply an update input.

  BREAKING CHANGES:

  - `defineSettings` has no `update` mode any more: the update procedure always merges the fields it receives. Remove `update: "merge"` or `update: "replace"`.

- fe5dedc: Team members see the pages and commands their team role allows.

  - A page, menu entry or settings section now opens for every team role that may use it: a Viewer sees pages that only read, a Responder pages that operate. Before, only Editors and Owners did, although the server already allowed the calls.
  - Someone who may edit one object is no longer offered to create new ones when their team may not; the server refused that already.
  - The command palette offers a command when its page opens for you, also through a team. Before, it looked at global access only.
  - When the access service does not answer, a check for "any team access" fails instead of passing.
  - The "You can call" filter of the API reference no longer lists create calls for a team that may only edit.

  For plugin authors: `signalService.sendToAuthorizedUsers` takes `resourceId`. With it the signal goes to exactly the people who may read that object, team roles and private objects included.

  BREAKING CHANGES:

  - `CommandDefinition` and search results take `gate` (a `Gate`, usually the one of the page the command opens) instead of `requiredAccessRules` and `manageCapability`. `filterByAccessRules` is removed, and a result no longer tells the browser which rules it needs.
  - `GatePrincipal.manageableTypes` is replaced by `teamGrants` (`{ read, operate, manage, create }`), built with `teamGrantTypes(...)`. `auth.myTeamGrantTypes` returns the caller's.
  - A `{ procedure }` gate on a `create` procedure passes only for a creator grant, the declared parent or a declared sibling type. Give a page that also edits `{ any: [{ procedure: create }, { procedure: update }] }`.
  - `sendToAuthorizedUsers` no longer takes `pluginMetadata`.
  - `teamPersona({ roles })` in the frontend test kit sets the role a team holds.

- b70153d: German calls say English names such as "Schwifty", "Website" or "Network"
  clearly. The voice used to speak the language marks around such words ("en
  Schwifty de") and sounds it never learned. Stored audio of these voices is
  rendered again on its own. The waiting phrases no longer contain "Mhm" or "Hm",
  which a voice spells out letter by letter.
- fe5dedc: Assistants see every entry of the speech library. The list was cut off after the first voice, so an assistant could not find or install the others.
- fe5dedc: Voice settings speak of the person called. They said "the caller", but Checkstack is the one that calls.
- fe5dedc: The voice status says that speech recognition is being installed, instead of that no speech server is connected. Switching to another speech model keeps the old model in use until the new one is downloaded. An assistant that previews a voice gets the length and the text, not the audio.
- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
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
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/frontend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/notification-common@2.0.0
  - @checkstack/problems-common@1.0.0
