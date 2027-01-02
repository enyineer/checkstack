# @checkstack/speech-neural-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/voice-backend-api@1.0.1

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

- fe5dedc: German calls on your own servers: a new natural voice, **Kokoro (German)** (Software Mansion, Apache-2.0, installed on request next to the English voices, uses eSpeak NG), German reading of dates, times, numbers, units, host names and IT words, and Whisper models for many languages (base, small and compressed small). Speech recognition is never asked to understand a language the installed model cannot.

  A neural voice model that was not used for 15 minutes is released. Pronunciations now match whole words across letters with accents and umlauts, and an abbreviation with a pronunciation of its own is no longer spelled out in German.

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

- fe5dedc: Speech engine and voice languages are now structured and filterable. A library entry's `languages` is no longer free text: it is `{ kind: "tags", tags: ["en-US", "en-GB"] }`, `{ kind: "many", count?, tags }` or `{ kind: "depends" }` with BCP-47 tags, and a voice may carry a `language` tag. The speech library page names the languages with `Intl.DisplayNames` in the viewer's language, has a **Language** filter, and groups the voices of a model by dialect.

  Kokoro gains four British English voices (Emma, Isabella, George, Fable), phonemized with the British dictionary, and an install variant **Multilingual** with Spanish, French, Italian, Brazilian Portuguese and Hindi voices. The variant installs the eSpeak NG entry (GPL-3.0, downloaded on request from Alpine, run as a separate process, never vendored) after the license is acknowledged. Library variants can now be a set of files, carry their own languages and notice, and require other entries; a voice names the file that holds it and is offered only while that file is installed. Voice previews speak a sample in the voice's language. eSpeak lists the languages it names, so the filter can find it.

  The Multilingual voices were checked by synthesizing a test text per language with the real model and transcribing it with a multilingual Whisper model: eSpeak NG's phonemes are mapped to Kokoro's symbols with the same replacement table as the reference pipeline (misaki), and symbols the model's vocabulary lacks are dropped. The language filter also finds a language that only another variant offers (for example Spanish on Kokoro) and points to that variant. The eSpeak entry is named "eSpeak NG", and the per-language default engine is picked from a language list instead of typing a locale.

  BREAKING CHANGES:

  - `SpeechLibraryEntryMeta.languages` changes from `string[]` to the structured value above. Library entries of your own must pass tags (`languages: { kind: "tags", tags: ["en"] }`) instead of display text. Entry metadata is never stored, so no data migration is needed.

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

- fe5dedc: Administrators can set how fast each voice speaks on phone calls, from 70 % to 130 %, under Voice calls > Voices or with `setSpeechSpeed`. The preview plays a speed before it is saved. Engines declare `TtsEngine.speedRange` and receive `SynthesizeArgs.speed`; a library entry or voice may declare a `defaultSpeed`, and an entry a `defaultSpeedByLanguage`.

  Built-in voices now start at their own speed, mostly 80 % or 90 % (German with Anna: 80 %), until you save another one. Fixed texts of call flows are prepared again at the new speed. No action is needed.

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Phone calls sound right at the start and while Checkstack thinks.

  - A SIP call starts speaking 1.2 seconds after the phone is answered instead of 0.2, so the first words are not lost. It lets a greeting finish, for at most 3 seconds. Twilio calls start with a pause of 1 second.
  - The sound while thinking no longer stutters or freezes. The natural voices synthesize on a thread of their own and SIP audio is sent from another, so speech synthesis cannot delay the audio or the rest of the server.
  - The sound no longer appears as a short blip and fades out more gently.
  - `assertSpeaksAfterPickup` now allows 2 seconds of silence after the answer instead of 1.
  - The docs index reflects the new timing of calls.

- fe5dedc: Declare the plugin's display `title` in its plugin metadata and give every registered definition a human name, as the platform now requires. Also regenerates the docs index with the new "Display names for ids" developer guide page.
- b70153d: German calls say English names such as "Schwifty", "Website" or "Network"
  clearly. The voice used to speak the language marks around such words ("en
  Schwifty de") and sounds it never learned. Stored audio of these voices is
  rendered again on its own. The waiting phrases no longer contain "Mhm" or "Hm",
  which a voice spells out letter by letter.
- fe5dedc: The speech library cards are easier to read. Engine names no longer break one letter per line on a phone (the title has its own row, the badges sit under it), sizes are real ("480 KB", "5 MB", "1.2 GB") and an unknown size says so instead of showing "1 MB", memory and disk use one unit (1.2 GB, not 1200 MB), strengths and limitations are bullet lists, and speed and licenses sit behind a "Speed and licenses" disclosure in plain words. "Only with" shows the call provider's name (new `onlyWithProviderName` on the library status), the recommended voice leads its group, and the "Both" badge reads "Speaks and listens".

  The intro and model picker copy of the speech library no longer talks about settings, checksums or SHA-256, and a connection's API key is picked from the stored secrets (with a "new secret" option) instead of typing a secret name.

- fe5dedc: The settings of voice calls stand in the order you set them up: Phone provider, Call flows, Voices, Pronunciations, Assistant. Call flows are a table, and a card on a phone, so a long name no longer breaks in the middle of a word. The "Install a voice" step stands on the same page as the choice of the phone provider, and every text that sends you to another setting is a link.

  A card under Voices starts with the languages, how it sounds, the size and where it runs. Requirements, cost, privacy, licenses and the files for an installation without internet access are under "Details". The defaults appear once something is installed.

  The call flow editor speaks of steps and answers. A step is called by its title and by what it says, never by its id, and the field for that id is gone. Problems read like `"Press 9" of Ask for a key has no next step`. Texts show "system name" instead of a placeholder in braces, a new step does not open with a list of errors, and the buttons that add a step fit on one line.

  A test call says how it ended in words. An entry of the speech library can name how it sounds with the optional field `quality`.

  BREAKING CHANGES:

  - `renameNodeId` left `@checkstack/voice-common`: ids of steps are not edited any more.
  - `formatBytes`, `formatMegabytes` and `sizeText` left `@checkstack/voice-common`: use `formatBytes` of `@checkstack/ui`.
  - `nodeTitle` answers "Unknown step" for a type that is not installed, not the id of the type. For the name a person reads use `flowStepName`.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/backend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/voice-backend-api@1.0.0
