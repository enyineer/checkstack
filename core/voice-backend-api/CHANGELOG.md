# @checkstack/voice-backend-api

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/voice-common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Export every shared name from one package

  Editors offered the same type from two packages. Each name now has one home, and importing it from anywhere else fails to compile.

  BREAKING CHANGES:

  - `Versioned`, `migrationChain`, `defineHook`, `secret`, `configString`, `configNumber`, `configBoolean`, `Logger`, `TransportClient`, the assertion types and the JSON schema helpers are exported by `@checkstack/common`, no longer also by `@checkstack/backend-api`.
  - `defineAutomationTemplate`, `entityRef`, `TargetDimension` and the related types are exported by `@checkstack/automation-common` only.
  - `SystemSignal`, `SystemSignalTone`, `SystemSignalsMap` and `signalStatusKind` are exported by `@checkstack/triage-common` only.
  - `NotificationSubject` and `SUBJECT_STATUS_EMOJI` are exported by `@checkstack/notification-common` only.
  - `CapabilityLevel` and its helpers, and `PluginSource`, are exported by `@checkstack/common` only.
  - `StorageSizeClass` and `AdapterCapabilities` are exported by `@checkstack/storage-common` only.
  - `CallEvent`, `CallOutcome`, `PlaceCallRequest` and `SpeechReply` are exported by `@checkstack/voice-common` only.
  - `DocumentVersioning` and `assertDocumentVersioning`, `ListServicesAcrossStreamsSchema` and `BROWSER_STEPS_KIND_ID` are no longer exported. `MAX_OTLP_VALUE_DEPTH` is exported by `@checkstack/otlp-wire` only.

- fe5dedc: Use one word per concept in every contract

  A contribution has an `id`, a `label`, an optional `description`, an `icon` and an `order` (lowest first), whichever extension point it goes to. Voice providers and GitOps provider types are registry definitions now, so they can set `order`, `docsUrl` and `icon` like every other entry. The fields of the API and the stored values keep their names.

  BREAKING CHANGES:

  - The name of a contribution is `label`. It replaces `displayName` (voice providers and engines, mention providers), `name` (search providers, automation templates, AI skills, speech library entries), `title` (triage sources, storage namespaces, AI guidance, AI tools, embed and dashboard widgets) and `kindLabel` (secret references).
  - The own id is `id`. It replaces `sourceId`, `scope`, `view`, `dimension`, `kind` (satellite capability), `name` (usage metric), `dataSourceId`, `widgetId` and `visualizationId`.
  - A position is `order`, lowest first. It replaces `priority` of search providers and triage responders and `rank` of triage task kinds. Search providers sorted the highest first: turn your number around (the default is 100).
  - "The strongest wins" is `precedence`: it replaces `priority` of text-to-speech and speech-to-text engines.
  - `featured` of a check template is `featuredOrder`.
  - An icon is `icon`, not `iconName`, for commands and alert types. An alert type has `label`, `description` and `icon` directly, not in `display`.
  - A connection check is `testConnection`, not `test` or `testDraft`. The result of an action, a delivery and a parse says `ok`, not `success`. The default secrets backend says `isDefault`, not `default`.
  - A dashboard data source has `query: Versioned`, a visualization has `options: Versioned` and a satellite capability has `payload: Versioned`. They replace the separate schema, version and migrations fields. The stored version numbers are the same.
  - A satellite capability handler no longer receives `version`: the platform migrates the payload first.
  - The argument of `register` is the definition. `aiToolExtensionPoint`, `aiScriptContextExtensionPoint` and `problemMuteSourceExtensionPoint` have no wrapper object, and `defineStorageAdapter` takes the adapter. `registerTemplates` is `register`.
  - `storedConfig` of a GitOps provider type is `config`.
  - `ai.title` and `ai.name` of a procedure are `ai.label` and `ai.id`.
  - `order` is optional in the metadata of system tabs, overview cards, settings sections and signals tabs, and `readGate` is `gate`.

- fe5dedc: Hook ids follow the `<plugin>.<noun>.<event>` convention and every hook declares `version` and `description`.

  BREAKING CHANGES:

  - `oncall.on-call-changed` is now `oncall.on-call.changed`, `voice.speechLibrary.changed` is now `voice.speech-library.changed`, `secrets.changed` is now `secrets.secret.changed` and `automation.target.membershipChanged` is now `automation.target.membership-changed`. Each keeps the old id in `legacyIds`, so deliveries queued under it still reach their consumers; the exported hook constants keep their names, so subscribers through them need no change. Anything that matched on the literal id string (an integration event filter, an automation trigger on the hook id) must use the new id.
  - `automation.entity.changed` and `automation.target.membership-changed` are marked `internal` (plumbing of automation-backend, not a plugin contract).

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

- fe5dedc: @checkstack/voice-backend-api exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `KnownSpeechArtifactKind`, `flowOrder`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

- fe5dedc: Every plugin-defined id now carries a REQUIRED human name, so the UI never has to show a raw id.

  BREAKING CHANGES:

  - `FilterDefinition.label` (automation-backend-api), `ReadinessCheck.label` and `PluginReadinessCheck.label` (backend-api), git-ops `EntityKindDefinition.label`, `TriageIssueSource.title`, `TriageTaskSource.title`, `TriageTimelineProvider.title`, `CallConversationEngine.displayName`, `StorageNamespaceDefinition.title`, `ProblemMuteSource.noun` and `NotificationAcknowledgeAction.label` are required (previously optional and defaulted to the id or the name).
  - New required fields: `PinnedArtifactProvider.label` (outbound-proxy-backend-api), `EntityLinkProvider.label` (embed-backend-api) and `PublicHostResolver.label` (backend-api).
  - `HomeSectionMetadata.title` and `DashboardSectionMetadata.title` (frontend-api) are required.
  - Add the missing field to every registration; see `plans/problem-page/NAME-INVENTORY.md` for the full before and after.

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

### Minor Changes

- fe5dedc: Phone calls about alerts are reported as they really ended, and more of them get through.

  - The delivery log and the timeline of an on-call alert show whether somebody picked up the phone, with the reason when nobody was reached. Before, a call counted as delivered as soon as it was queued.
  - A call that finds the line busy, or that the phone provider cannot place, is made again up to two times.
  - A call that was not needed anymore is described as such in the API: `getDeliveryAttempts` returns it as `success` with the reason in `errorMessage`.
  - A phone gets one call at a time. Several alerts for the same person are announced in one call instead of ringing one after the other.
  - A waiting call is not made when somebody already took care of the alert, or when it could not start within 15 minutes. The other alerts of that call still get theirs. A call whose job was lost is queued again.
  - An on-call alert uses the default call flow of the team that owns the system.

  For plugin authors: a notification channel may answer `pending: true` and report the outcome later through `deliveryReportServiceRef`; `DirectAcknowledgeService.isStillNeeded` and the optional `isStillNeeded` of an acknowledge action say whether an alert is still open; `NotificationPayload.teamId` names the responsible team; `voice.call.finished` carries `detail` and `willRetry`, and the status `not_needed` for a call that was not placed because the alert was already taken care of.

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

- fe5dedc: Call flows have a language: English or German. A call speaks and listens in the language of the flow it runs, and every text of a flow is written in it. **New call flow** can start from the alert call in German, and the editor says when a German voice or a speech model is missing. Existing flows stay English and say what they said before.

  The **Language** setting of the phone channel is gone (a stored value is ignored).

  The interpreter's own sentences ("Sorry, I can't answer that.", "Anything else?") are spoken in German in a
  German flow, and the call assistant never says a German sentence that claims it acknowledged, escalated or
  changed something.

  BREAKING CHANGES:

  - `SUPPORTED_LOCALES` is removed from `@checkstack/voice-common`. Use `FLOW_LANGUAGES`.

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

- fe5dedc: Pressing a key in an on-call phone call can now send the page on, and the outcome cards of a call flow are real end cards. `voice.action` has three variants shown as distinct cards: **Acknowledge** (takes the page), **Escalate** (new: moves the page to its next escalation level right away; at the last level the policy's usual end applies, repeat or expire; people still reached at the earlier level can still acknowledge) and **Decline** (only recorded; the level's timer decides, exactly as before). Behaviour is the meaning of the card, never a setting of it. The outcome cards are terminal: they have no `done` output and end the call after their confirmation text. The built-in default flow now reads "Press 1 to acknowledge, press 2 to escalate to the next person, press 9 to repeat", with 2 leading to Escalate and no answer to Hang up; flows already stored are not replaced.

  Oncall records "declined on a phone call" and "asked to escalate on a phone call" on the page timeline and shows "Escalated to level 2: Name asked on a phone call". Simultaneous Escalate presses on any pods escalate exactly once (one conditional update claims the page's timer). New hook `oncall.page.declined` and automation trigger "Page declined"; `oncall.page.escalated` gains an optional `reason` (`timeout` or `requested`); the call outcome `escalate` is new on `voice.call.finished`. The migrations add `page_events.notification_id` (nullable, unique per event type) so a call maps back to its page, and rewrite stored call flows (see below).

  BREAKING CHANGES:

  - `voice.action` no longer has a `done` output (`VOICE_NODE_PORTS.action` is empty, `PORT_DONE` is unused) and `ActionKind` gains `escalate`; `CALL_OUTCOMES` and `PAGE_EVENT_TYPES` gain `escalate`, `declined` and `escalate_requested` (exhaustive switches need new cases).
  - Migration `0009_outcome_cards_terminal` converts stored flows: Say cards and a Hang up that followed an outcome card are folded into its confirmation text and removed, which is exact for fixed texts reached only from there. An outcome card that led on to a question, a Pause, an assistant-written Say or a Say shared with other outputs now ends the call after its own confirmation (the decision is unchanged; a notice names the flow).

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

- fe5dedc: A call now ends only at a Hang up node (or an outcome card), never through a setting on an output. In the editor, "Hang up here" is replaced by "Add hang up node here" (picker) and "Add hang up node" (canvas), which create a Hang up node and connect the output to it; several outputs can share one Hang up node. Migration `0008_hangup_nodes_for_end_ports` converts every stored flow: each end port becomes an edge to one shared, silent Hang up node and `endPorts` is dropped (idempotent). The default flow gains a Hang up node. An unconnected output still ends a call at run time as a safety net for stored calls; a call that used to end at "No answer" now records the outcome `hangup` (it was `timeout`).

  BREAKING CHANGES:

  - `endPorts` is removed from flow nodes and from compiled flow nodes: connect the output to a Hang up node instead.
  - `endAt` is removed from `@checkstack/voice-common`: use `connect` to a Hang up node (the editor's `applyDestination` with the `hangup` choice does it).
  - `destinationOf` no longer returns `"end"`: an output leads to a node id or is not connected (`undefined`).
  - The validator reports an unconnected output as an error whose message tells you to connect it to a Hang up node.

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

- fe5dedc: Webhook-driven voice providers and a sweep for lost calls.

  `@checkstack/voice-backend-api` adds `voiceProviderHostRef` (`VoiceProviderHost`): a provider whose calls are driven by webhooks on any pod (Twilio) reads a call's flow and interpreter state, reports events and fetches its saved settings through it instead of through the pod-local `onEvent`. Every method is scoped to the calling provider.

  `@checkstack/voice-backend` provides that host from the call record in Postgres and adds a once-a-minute job that fails calls stuck in `queued`, `placing`, `ringing` or `answered` for 20 minutes with the reason "no result from provider", through the normal event path (timeline, `voice.call.finished` hook).

  State and scale: no new state; the host and the sweep read and write the existing `call_records` table, so every pod sees the same calls, and the sweep is safe on every pod at once because the event reducer locks the row and ignores a call that already ended.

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

- fe5dedc: Calls on which Checkstack speaks no longer start with several seconds of silence. Everything a call can say is prepared first and the phone is dialed once it is ready. Fixed sentences are stored and prepared only once, with every voice including your own speech server, until their text, the voice or a pronunciation changes, so only the part about the alert takes time. Texts the assistant writes are finished before the call too; only its answers to what the person says are created during the call. A call waits 15 seconds at most; if its first sentence is still not ready at pickup, a short fixed line is heard first. The sentence a caller is waiting for has priority over speech prepared ahead. Provider authors can check for silence after pickup with `assertSpeaksAfterPickup` from `@checkstack/voice-backend-api/testing`.

### Patch Changes

- fe5dedc: Remove a stale `checkstack.engines` range (`^0.149.0`) that excluded Checkstack 1.0, so the package could not be published for the release candidate.
- fe5dedc: A plugin that passes its unit tests starts on a real instance.

  Every extension point declares what its methods take (`createExtensionPoint({ contributions })`): how an id is written, and which configs must be described and bounded. `createTestPlugin` and `checkstack-scripts doctor` check contributions against it with the new `checkContribution`, and jobs and workers with the new `createJobClaims`. Before, they accepted what the host refused at boot.

  BREAKING CHANGES:

  - `createTestPlugin` throws where the host would: on a contribution without an id, with an id outside the plugin's namespace or used twice, on a config schema with an undescribed or unbounded field, and on a misspelled method of an extension point handle. Fix the contribution; the plugin would not have started.
  - `createTestPlugin` throws on a repeated job or worker id and on an invalid cron pattern. Give each its own id and a valid pattern.
  - `createTestPlugin` throws on two hook subscriptions with the same `workerGroup` and when a plugin emits a hook of another plugin. Give each subscription its own group and emit only your own hooks.
  - `createTestPlugin` throws on a hook payload its schema refuses, in `emitHook` and `fireHook`. Send a payload of the declared shape.

  The host uses `createJobClaims` too, so both always agree. A job with an invalid cron pattern now fails when the plugin registers it.

  A scaffolded speech engine now gets the id a host accepts for its library entry (`<plugin id>.<name>`).

  Pass `firstParty: true` to test a plugin that ships with the platform; built-in plugins keep a few ids from before these rules.

- fe5dedc: German calls on your own servers: a new natural voice, **Kokoro (German)** (Software Mansion, Apache-2.0, installed on request next to the English voices, uses eSpeak NG), German reading of dates, times, numbers, units, host names and IT words, and Whisper models for many languages (base, small and compressed small). Speech recognition is never asked to understand a language the installed model cannot.

  A neural voice model that was not used for 15 minutes is released. Pronunciations now match whole words across letters with accents and umlauts, and an abbreviation with a pronunciation of its own is no longer spelled out in German.

- fe5dedc: A phone call confirms an acknowledgement only after it was stored. A failed store is retried, and otherwise the call says that the alert is still open.
- fe5dedc: An installed plugin runs on the platform's own copy of the `@checkstack/*` packages, `zod`, `drizzle-orm` and `@orpc/*`.

  Security: before, an installed plugin could bring its own copy, and the platform then did not know which of its settings are secret. Such values were stored in plain text and returned to the browser. Values that were stored that way are encrypted automatically once the platform and the plugin have started. A package that would load another copy is refused.

  State that has to be one per process (registries, React contexts, brands) is now shared between copies in the backend and in the browser, and every error about a plugin carries a stable code such as `[CSP410]`, explained on the "Boot rules and errors" page.

  BREAKING CHANGES:

  - Ids are checked where they are written. `definePluginMetadata`, `defineHook`, `createSlot`, `createExtensionPoint`, `createServiceRef`, `createApiRef`, `defineFieldKind`, `defineOptionsResolver` and `defineConfigRegistry` throw on an id that is not `<pluginId>.<name>`.
  - `defineFieldKind` throws when the id exists with another value schema.
  - The result viewer kinds are renamed: `tlsCertificateChain`, `dnsRecords` and `sqlResultGrid` to `healthcheck.<same name>`, `browserSteps` to `healthcheck-browser.steps`, `httpSteps` to `healthcheck-http.steps`.
  - A hook payload schema that transforms to another type no longer compiles, and emitting a payload the schema rejects is an error in development.
  - `DEFINED_ACTION`, `DEFINED_TRIGGER`, `DEFINED_OUTCOME` and `DEFINED_ENTITY_TRIGGER` are strings, so the compiler says `use defineAction()` for a plain object.
  - Display-name namespaces of an installed plugin start with its plugin id.

- b70153d: German calls say English names such as "Schwifty", "Website" or "Network"
  clearly. The voice used to speak the language marks around such words ("en
  Schwifty de") and sounds it never learned. Stored audio of these voices is
  rendered again on its own. The waiting phrases no longer contain "Mhm" or "Hm",
  which a voice spells out letter by letter.
- fe5dedc: The settings of voice calls stand in the order you set them up: Phone provider, Call flows, Voices, Pronunciations, Assistant. Call flows are a table, and a card on a phone, so a long name no longer breaks in the middle of a word. The "Install a voice" step stands on the same page as the choice of the phone provider, and every text that sends you to another setting is a link.

  A card under Voices starts with the languages, how it sounds, the size and where it runs. Requirements, cost, privacy, licenses and the files for an installation without internet access are under "Details". The defaults appear once something is installed.

  The call flow editor speaks of steps and answers. A step is called by its title and by what it says, never by its id, and the field for that id is gone. Problems read like `"Press 9" of Ask for a key has no next step`. Texts show "system name" instead of a placeholder in braces, a new step does not open with a list of errors, and the buttons that add a step fit on one line.

  A test call says how it ended in words. An entry of the speech library can name how it sounds with the optional field `quality`.

  BREAKING CHANGES:

  - `renameNodeId` left `@checkstack/voice-common`: ids of steps are not edited any more.
  - `formatBytes`, `formatMegabytes` and `sizeText` left `@checkstack/voice-common`: use `formatBytes` of `@checkstack/ui`.
  - `nodeTitle` answers "Unknown step" for a type that is not installed, not the id of the type. For the name a person reads use `flowStepName`.

- fe5dedc: Every extension point declares a description and the version it appeared in (`since`), so the extension catalog, the API report and the plugin manager can show them.
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/voice-common@1.0.0
