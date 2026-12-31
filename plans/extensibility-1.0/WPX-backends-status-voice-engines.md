# WPX status: VOICE-ENGINES

## Changed APIs (old -> new)
- Engines moved out of core into plugins: `speech-flite`, `speech-espeak`, `speech-whisper`, `speech-openai-compatible` (OpenAI + self-hosted, one protocol), Twilio speech entry -> `voice-twilio`; `speech-neural` adapted. Core ships no engine/entry; only test fixtures remain. Guards: `scripts/speech-engine-plugins.test.ts`, `core/voice-backend/src/speech-guards.test.ts` (core names no engine).
- `speechLibraryExtensionPoint.register(entry)` -> `register({ entry, engineProblem?, testConnection? })` returning `localFiles()`, `localProgram()`, `connection()`. Entries declare `connection` (fixedBaseUrl/defaults/placeholders) instead of core hard-coding OpenAI. Recommended voice only via `recommendedRank`.
- V1 `AudioFormat` open (+ `outputFormats`/`inputFormats`), engine `locales`, `voices`, `libraryEntryId`; platform ranks by locale, refuses undeclared voice/format.
- V2 `VoiceProvider`: `config: Versioned`, `capabilities`, `displayName`/labels `Text`, `test()` -> `ConnectionTestOutcome`, host RPC `testProviderConnection` via `runConnectionTest`; `testSpeechServer` -> `ConnectionTestResult`.
- V3 `TranscribeRequest` + `SpeechTranscript` shared by engine and transcriber. V4 `CallConversationContext/ComposeArgs/RespondArgs`, label `Text`. V5 `SpeechPlatform` (`<os>-<arch>`), artifact kind, arch open. V6/K2 hook `outcome`/`status` open strings, documented.
- X3 qualified ids (`<pluginId>.<id>`) for TTS/STT/provider/assistant via `createOwnedRegistry` idMode "prefix"; assistant is single-slot with duplicate error naming both plugins.
- X7 voice-backend-api no longer exports G.711, cgroup parsing (only `effectiveCpuCount`), `applyRespellings`; deliberate audio surface documented.

## Migration
`core/voice-backend/drizzle/0006_qualify_ids.sql` (generated custom file, SQL via `qualifyIdsSql`): `call_records.provider_id`, `public.plugin_configs` rows `provider.<id>` + `active-provider`, `tts_clips.engine_id`. Idempotent; config rename guarded by NOT EXISTS. Populated-DB reasoning: UPDATEs match only old ids, no constraint touched. Not run against a live Postgres here (no DB in this sandbox).

## Tests
voice-backend 275, voice-backend-api 39, voice-common/frontend/prefetch/plugins all green (707+98 pass in the combined run). Added: engine/provider registries, locale ranking, voice/format guards, provider-config versioned migration, testProviderConnection, per-plugin entries/engine/registration tests.

## Docs/changesets
`speech-providers.md`, `voice.md`, `voice-sip-provider.md` updated; `.changeset/voice-engines-as-plugins.md` + one per new plugin. Extension catalog page and docs-index NOT regenerated (lead regenerates).

## Considered and accepted
- Library entry ids stay global/unqualified: they name rows, shared files and the per-pod `engines/<entry>` folder; a SQL migration cannot rename folders on every pod disk.
- Entry `meta` prose (name, summary, pros...) stays plain strings: it is also the wire DTO shared with the frontend; variant/voice labels (the listed finding) are `Text`.
- Legacy whisper selection import removed: the voice platform was never in any git ref or tag (untracked), so no released data has the old store.
- OpenAI + self-hosted share one plugin (same protocol; splitting needs a shared package).
- No scaffolder family templates exist for any plugin family (generic backend template only).
- Flow machinery (compile/interpret) now lives in voice-backend-api by the VOICE-FLOW agent's design; not a re-export from voice-common any more.

## Not done
- `generate:docs-index` / extension-catalog regeneration (lead). api-snapshot `voice.v1.json` regenerated with a scratch script (full `--write` blocked by other agents' automation breaking changes).
