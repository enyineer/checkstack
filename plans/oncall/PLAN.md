# On-call, paging and voice calls (before 1.0)

Decisions (from the user, 2026-12-17):

- Ships before 1.0, in PR #567.
- Schedules: Checkstack's own AND external providers from the start. The first
  external provider must be smoke-testable without anyone's account:
  **GoAlert** (open source, Docker image, real API). PagerDuty comes next and
  needs the user's account for a real smoke test.
- Voice: BOTH a voice provider API (Twilio first) AND direct SIP (Checkstack
  dials over a SIP trunk itself). DTMF "press 1 to ..." recognition required.
- A basic **call builder**: users with permission (and teams, for their own
  scope) change what a call says and what each key does.
- Multi-language later; English first. The data model carries a locale map
  from day one so adding a language is content, not a migration.

## What "on-call" means

The person (or people) who must respond to a system's problems **right now**,
resolved at a point in time from a schedule. On-call does four things:

1. **Assigns**: a new problem on a system gets the current on-call user as its
   responder (new concept: problems today have a team owner, no user).
2. **Pages**: a page is a notification kind that bypasses quiet hours and
   digests and needs an acknowledgement. It goes through any channel that
   supports it, including voice calls.
3. **Escalates**: no acknowledgement within N minutes -> next level of the
   escalation policy (secondary, team, manager). Acknowledging anywhere stops
   it: Checkstack UI, chat button (existing `NotificationInteractive`), or a
   key press in a call. It is the same acknowledgement as Home triage.
4. **Exposes**: "who is on call" on systems, groups, Home and My Tasks;
   automations get an "on-call changed" trigger and "page on-call" /
   "assign to on-call" actions.

## Packages and ownership (see .claude/rules/dependencies.md)

| Package | Layer | Owns |
|---|---|---|
| `core/oncall-common`, `-backend`, `-frontend`, `-backend-api` | domain | schedules, rotations, overrides, escalation policies, attachments (system / group / team), resolution, paging + escalation engine, responder assignment, schedule-provider extension point |
| `core/voice-common`, `-backend`, `-frontend` | platform | call flows (builder model, editor UI, interpreter), TTS engine extension point, voice-provider extension point, the `voice` notification strategy |
| `plugins/voice-sip-backend` | provider | SIP UA over a trunk: INVITE, RTP (G.711), RFC 4733 DTMF, audio playback |
| `plugins/voice-twilio-backend` | provider | Twilio Programmable Voice: TwiML `<Say>`/`<Gather>`, signed webhooks |
| `plugins/oncall-goalert-backend` | provider | GoAlert schedule source + alert hand-off |
| `plugins/oncall-pagerduty-backend` | provider | later; needs the user's account to smoke test |

Voice is a platform: oncall uses it through the notification system and the
call-flow contract, never the reverse. Providers depend on their platform's
`*-common` / `*-backend-api` only.

## Contracts (fixed here so agents can build in parallel)

### Voice provider (voice-common)

```ts
export interface PlaceCallRequest {
  callId: string;                 // Checkstack id, idempotency key
  to: string;                     // E.164 or SIP URI
  locale: string;                 // "en" first
  flow: CompiledCallFlow;         // see below
  variables: Record<string, string>;
}
export type CallEvent =
  | { type: "ringing" | "answered" | "no_answer" | "busy" | "failed" | "completed"; callId: string; at: string; detail?: string }
  | { type: "digits"; callId: string; at: string; stepId: string; digits: string };
export interface VoiceProvider {
  id: string;                     // "sip", "twilio"
  displayName: string;
  configSchema: ZodSchema;        // secrets via the secrets platform
  placeCall(args: { config: unknown; request: PlaceCallRequest; onEvent: (e: CallEvent) => Promise<void> }): Promise<void>;
  test?(args: { config: unknown; to: string }): Promise<{ ok: boolean; message: string }>;
}
```

Providers that cannot run the flow live (Twilio) translate it to the provider's
own language and report `digits` events from webhooks; SIP interprets the flow
in-process. The interpreter (voice-backend) maps a `digits` event to the step's
action and emits the outcome (`acknowledge`, `decline`, `repeat`, `goto`).

### Call flow (voice-common)

```ts
type Localized = Record<string, string>;      // { en: "..." }; fallback "en"
type CallStep =
  | { id: string; type: "say"; text: Localized }               // {{variables}}
  | { id: string; type: "gather"; prompt: Localized; timeoutSeconds: number; maxDigits: 1;
      keys: Record<string, { action: "acknowledge" | "decline" | "repeat" | "hangup" | "goto"; target?: string; confirm?: Localized }>;
      onTimeout: { action: "repeat" | "hangup" | "goto"; target?: string }; maxRepeats: number }
  | { id: string; type: "pause"; seconds: number }
  | { id: string; type: "hangup"; text?: Localized };
interface CallFlow { id: string; name: string; scope: { kind: "global" } | { kind: "team"; teamId: string }; steps: CallStep[]; isDefault: boolean }
```

Variables: `system.name`, `problem.title`, `problem.severity`, `since`,
`escalation.level`, `team.name`, `instance.name`. The builder validates that
every `goto` target exists and that the flow can reach an acknowledge key.
Resolution order for a page: escalation step's flow -> team default ->
global default (seeded: "Checkstack alert: {{problem.title}} on
{{system.name}}. Press 1 to acknowledge, press 2 to decline, press 9 to
repeat.").

Access: `voice.callFlow` read/manage, team-scopable (RLAC rules apply:
`accessPair("callFlow")` + `resourceType(..., "callFlow")`).

### Schedule provider (oncall-backend-api)

```ts
export interface ScheduleProvider {
  id: string;                     // "native", "goalert", "pagerduty"
  configSchema: ZodSchema;
  /** Who is on call for this external schedule in [from, to). */
  listShifts(args: { config: unknown; externalScheduleId: string; from: Date; to: Date }): Promise<Array<{ userRef: ExternalUserRef; start: Date; end: Date }>>;
  listSchedules(args: { config: unknown }): Promise<Array<{ id: string; name: string }>>;
  /** Optional hand-off: the provider pages instead of Checkstack. */
  createAlert?(args: { config: unknown; externalServiceId: string; summary: string; dedupKey: string; details: Record<string, string> }): Promise<{ externalAlertId: string }>;
  resolveAlert?(args: { config: unknown; externalAlertId: string }): Promise<void>;
}
```

External users map to Checkstack users by verified email (same rule as the
existing identity linking), with a manual mapping table for misses.

## State and scale

- Schedules, layers, overrides, policies, attachments, pages, page attempts,
  call records: Postgres, owned by their plugin. Every read is pod-agnostic.
- Escalation timers and call placement: delayed queue jobs; each page step is
  idempotent on `(pageId, level, attempt)`. An acknowledgement cancels the
  pending jobs and is checked again when a job runs (a race is harmless).
- External schedule shifts: cached in the shared platform cache with a short
  TTL; never pod-local.
- SIP: the pod that places a call owns its RTP socket for the call's lifetime
  (pod-local bookkeeping, `declareNonReactiveState`); the call record and its
  outcome are durable. `publicAddress` / port range are configuration.

## Data never breaks

Existing system contacts whose label matches "on call" become an on-call
attachment: a migration creates one native schedule per such system with a
single always-on layer holding those users. The label heuristic in
`core/catalog-backend/src/triage-on-call.ts` is then replaced by the oncall
resolution (no deprecation, no dual path).

## Speech and assistant in calls (user decision, 2026-12-17)

Calls can also take spoken answers, not only key presses.

- New step type `listen`: prompt, then record the caller's answer until
  silence (simple energy-based end-of-speech detection, max seconds), and map
  it to the same actions as keys (`acknowledge`, `decline`, `repeat`,
  `goto`) or to a spoken answer. Every `listen` step also accepts its keys, so
  a key press always works as a fallback.
- **Speech to text** is an extension point in `voice-backend-api`
  (`SpeechToTextEngine.transcribe({ audio, locale }) -> { text, confidence }`).
  Built-in engine: **whisper.cpp** with the small English model, run as a
  subprocess. The model is downloaded on first enable (admin action, checksum
  verified, stored in the data volume), not baked into the image. Twilio uses
  its own speech recognition (`<Gather input="speech">`) and reports the text.
- **Assistant**: `voice-backend-api` defines a `CallConversationEngine`
  extension point; `ai-backend` contributes the implementation, so voice keeps
  working (keys only) when AI is not configured. In a `listen` step with
  `mode: "assistant"` the engine gets the transcript, the call's variables and
  the allowed actions, and returns either one of the step's actions or a short
  spoken answer ("What is wrong?" -> reads the problem summary). It runs with
  the CALLEE's Checkstack permissions, read-only tools only; the only writes a
  call can make are the flow's own actions. Spoken text is untrusted input.
- **Assistant-written speech** (user decision): a `say` step can use
  `source: "assistant"` instead of fixed text. It holds an instruction
  ("Briefly describe what happened and what is affected"), a max length
  (default 40 words) and a REQUIRED fixed fallback text. The
  `CallConversationEngine` gets a `compose({ instruction, variables, locale,
  maxWords, callee })` method that writes the sentence from the problem's real
  data (read-only tools, the callee's permissions), which is then spoken by
  TTS. To keep calls responsive, composing starts when the call is queued and
  must finish within a time budget (default 4 s, before the step is reached);
  otherwise, or without AI configured, the fallback text is spoken. The
  builder previews a composed sample against a real recent problem. Generated
  text is plain speech only: no markup, no numbers read as digits blocks,
  no secrets (the same redaction as assistant chat).
- Builder: `listen` steps show phrase hints per action ("yes", "acknowledge",
  "I'm on it") used by a cheap keyword matcher before the assistant is asked,
  so common answers need no AI call.

## Phases

1. **In parallel**: oncall core (model, schedules, resolution, UI, migration);
   voice platform (call flows, builder, interpreter, TTS with espeak-ng,
   notification strategy, fake provider); SIP provider protocol core
   (tested against Asterisk / SIPp in Docker).
2. **In parallel**: paging + escalation + responder assignment + automations;
   GoAlert provider (Docker smoke test); speech to text + assistant in calls; Twilio provider (stub contract tests;
   real smoke test needs the user's account); SIP wired to the voice platform.
3. Docs, guard tests, E2E, screenshots, final checks.

## Closed in the final on-call pass (2026-12-18)

Service key secrets follow the secrets use rule (`decideServiceSecret`); a
person you page may acknowledge that page (`acknowledgeNotifiedPage`) and the
policy editor and save warn about people without the operate rule; policy
person targets are read-checked; expired pages close the external alert and an
incident resolving resolves its pages; responder control on the problem and a
sensible Home responder; call-flow picker per policy level (voice reads
`callFlowId` from the page payload already); mirrored schedules can be edited;
the verified-email index pages through all users; GoAlert multi-rotation IT;
GoAlert in the E2E lane; `whoIsOnCallForGroups` chunking test; notifyUsers
delivery read-back IT. Still open from the list below: PagerDuty, the
voice/speech leftovers and the items marked there.

## Open items from phase 1 (each must be closed before 1.0)

- Attach authz: attaching a schedule to a system/group must also require READ
  on the schedule; policy create/update must require READ on every target
  (schedule/user/team); team attachment needs manage on the team too.
- Migrated schedules have no owning team: backfill the owning team from the
  system's owner team (idempotent boot backfill through the auth API, not a
  cross-plugin SQL write).
- A schedule whose provider plugin is missing: reads answer "unknown" with a
  reason, never throw for the whole system view.
- `whoIsOnCallForGroups` caps at 200 rows: page or chunk it.
- Policy editor: call-flow picker for `callFlowId` (needs voice-frontend).
- External users: email mapping + manual mapping table; resolve
  `providerConfigRef` into the integration connection's config.
- `generate:extension-catalog` index page is over its size cap: split it.
- oncall IT tests must run in the integration lane (`*.it.test.ts`, CI).
- No browser check yet of the on-call UI: screenshots + E2E.
- Voice: a sweep for calls stuck in "placing" when a provider never reports a
  terminal event; run espeak-ng for real in the built image; an end-to-end
  test that a real notification's acknowledge is triggered by a key press;
  Postgres IT + Playwright E2E for the builder; remove the scaffold changeset
  `voice-initial.md` if superseded.
- Settings mode leftovers: JSDoc on `triageResponderExtensionPoint` and the
  voice extension points so `generate:extension-catalog` runs (adds
  `SidebarModeSlot`); nav-depth E2E at 375px and against real entities (an
  existing role / announcement), plus a focus-on-mode-change unit test.
- Final pass: CLOSED. Docs index, export snapshots, extension catalog, SDK, embed
  schema, api snapshots (additive only, no `--accept-breaking`) and typecheck
  references regenerated; lint, typecheck, the unit suite, `bun run check`, the
  integration lane, the GoAlert and Asterisk protocol ITs and the full E2E suite
  are green (see the closeout report for counts). Only `check:migrations` flags
  the untracked `drizzle/` dirs of oncall, voice, voice-twilio and the problems
  `0003` migration, because nothing is committed; every package's `generate`
  reports "up to date" (no schema ahead of its migrations).
- GoAlert leftovers: CLOSED. Editing the provider, connection and schedule of an
  existing mirrored schedule has an E2E (`oncall-goalert.spec.ts`, second test:
  switch through the picker against a real GoAlert, the stored reference and the
  resolved people change); `oncall-goalert.spec.ts` needs the GoAlert of
  `docker-compose-it.yml` and is skipped without `CHECKSTACK_E2E_GOALERT_URL`
  (use `http://127.0.0.1:<port>`: GoAlert checks the referer against its public
  URL, so `localhost` fails its sign-in); the `oncall` auth scope for
  `listUserIdentityFacts` is tested; `bun.lock` passes
  `bun install --frozen-lockfile`. Closed afterwards: the verified-email index
  has no user cap (a keyset walk in batches of 1000 over every user, test with
  250k users), multi-rotation / time-restricted / overridden GoAlert schedules
  have protocol IT coverage against the real GoAlert (two rotations, a
  weekday-restricted rule, a replace and an add override), and GoAlert is in the
  CI E2E lane (`pr-checks.yml` starts the `goalert` compose service and passes
  `CHECKSTACK_E2E_GOALERT_URL`; the spec fails instead of skipping when `CI` is
  set and the URL is missing, guarded by `scripts/satellite-image-no-speech.test.ts`).
- Open-items closeout: CLOSED. Policy warnings are judged per attached system
  (`attachedSystemIdsOf`, `auth.listAccessibleObjectIds` over the policy's
  systems; an unattached policy falls back to any system; `previewPolicyWarnings`
  takes an optional `policyId`); the CPU limit follows `/proc/self/cgroup`
  (v2 and v1, tightest quota up the parents); speech pod reports are swept on
  every heartbeat and removed on graceful shutdown; the satellite image carries
  no speech engine (guard test).
- Speech/assistant leftovers: CLOSED. `voice-speech.spec.ts` is green (3 runs) with
  screenshots; whisper latency measured natively and in the arm64 image
  (small.en needs about 4 free cores, so `base.en` was added as a pinned,
  selectable model and the budgets are per step: `budgetSeconds`,
  `transcribeSeconds`, `assistantSeconds`); call assistant runs are metered
  like chat (connection spend cap, `ai_spend` ledger, per-user tool budget, 400
  output tokens per step); the AI connection for calls is a voice setting, never
  "the first connection"; remove-model action; multi-pod: the model CHOICE is
  shared config, each pod keeps and fetches its own file (documented, a shared
  volume needs no change); the voice strategy plays the page's `callFlowId`;
  Twilio assistant mode has a contract test through the stub (and the webhook
  no longer asks the assistant about answers a phrase matches);
  espeak-ng and whisper.cpp verified in the built image; `core/e2e/test-results`
  cleaned. Closed in the final pass: the AI action runner
  (`agent-runner.ts`) enforces the spend cap, writes the ledger and counts tool
  calls against the tool budget (guard: `metering-guard.test.ts`, every
  model-calling file of ai-backend must be metered; the title call is metered
  too); whisper threads and `recommendedModelId` follow the container CPU quota
  (cgroup v2 `cpu.max`, v1 `cfs_quota_us`, tested with fixture files); every pod
  reports its model state to shared config and the settings page shows "Ready on
  N of M instances" (`speech-pod-status.ts`); on-call policy warnings count team
  Responder grants; a Postgres IT covers the Home responder summary of several
  problems through triage's aggregation. Still open: a real-hardware latency run
  on a typical cloud vCPU.

## Phase 3 decisions (2026-12-18, user-approved, before 1.0)

### Call flow editor (replaces the list builder)
- Graph model: nodes with named outputs (`1`..`9`,`0`,`*`,`#`, `no-answer`, `invalid`, `done`, per-node specific) and edges. Voice is unreleased, so no data migration: the stored flow shape changes freely.
- Desktop/tablet: `@xyflow/react` canvas (already used by dependency-frontend) + inspector panel. Connect by drag AND by tap (tap output, tap target node) for touch and keyboard.
- Phone: outline view of the same graph (node cards, each output a "goes to" picker, edit in a bottom sheet) + read-only pinch-zoom overview.
- Validation shown on the canvas and blocks save: unconnected output, unreachable node, loop without repeat limit.
- Locales, assistant-written speech, preview and test call move into the node inspector.

### Speech provider library
- Extension points in voice-backend-api for TTS and STT providers with metadata: requirements (CPU cores, GPU, RAM, disk), latency, languages, cost, privacy ("audio leaves your instance"), pros/cons, setup kind (in-app install, connect to self-hosted server, cloud key).
- Library page lists every adapter with a per-pod requirement check.
- 1.0 scope: local CPU (espeak-ng, Piper, whisper.cpp), self-hosted speech server connector (GPU, e.g. faster-whisper / OpenAI-compatible endpoint; docker-compose snippet + Test), ONE cloud option, and provider-native speech (Twilio). More cloud options after 1.0.
- LICENSE RULE: Checkstack is Elastic-2.0. Never vendor or bundle (in the repo or Docker image) software whose license is incompatible (e.g. GPL/AGPL). Downloading such software at install time on the user's request, not vendored, is acceptable. Record each engine's license in its library entry and in a license test.
- KNOWN VIOLATION TO FIX: espeak-ng is GPL-3.0 and is currently apt-installed into the Docker image. Remove it from the image; make it an install-on-request library entry (downloaded per pod, like the whisper models). The default TTS must then be a compatibly licensed engine or provider-native speech.

### Install-on-request engines reach every pod automatically
- Desired state lives in Postgres: which library entries are installed, each with a pinned version and SHA-256 per OS/arch. Installing in the UI only writes that row.
- Every app pod (NOT satellites: satellites never place calls, so no speech engine belongs in Dockerfile.satellite; remove espeak-ng and whisper.cpp from it) runs a reconciler at boot and on a change event: compares its local `<CHECKSTACK_DATA_DIR>/voice/` with the desired state, downloads what is missing from the pinned upstream source (e.g. the distro package repo for native programs, extracted without root), verifies the checksum, and reports per-pod status (installing / ready / failed + reason) in a shared table shown in the library.
- A pod is ready for normal traffic while installing; voice work only runs on pods whose speech is ready (queue workers claim call jobs only then), so a fresh pod never places a call with a missing engine.
- Persistent `CHECKSTACK_DATA_DIR` volume means restarts skip the download. Optional mirror URL for air-gapped installs. Optional prefetch command (`checkstack speech install`) for an init container, so a pod can start with everything already present.
- Uninstall removes the row; pods delete their copy on the next reconcile.
- Tests: reconcile on an empty data dir installs, checksum mismatch fails and reports, a second pod sees the same desired state, and the image guard proves no GPL engine is in either Dockerfile.
- Download sources, tried in order, all verified against the pinned SHA-256 (so the source does not need to be trusted): (1) the shared blob store, (2) admin-configured mirrors (a package-repo mirror URL per format, or a generic artifact mirror base URL), (3) the pinned upstream. Every outbound download goes through the platform outbound proxy settings.
- Download once, share with all pods: the first pod that fetches an artifact stores it in the shared blob store (the content-addressed store script-packages already has; lift it into a platform package so voice can use it without depending on a domain plugin). Other pods pull from there, so only one pod ever needs outside access.
- Fully air-gapped: the library offers each entry as an offline bundle (download link to the exact pinned files) and an "Upload bundle" action that verifies the checksums and puts the files in the shared blob store.

## Phase 3b: storage adapters and outbound network (user-approved 2026-12-18, before the speech library)
- Big files never go into Postgres. New PLATFORM plugin `storage` (`storage-common`, `storage-backend-api`, `storage-backend`, `storage-frontend`): streamed, content-addressed (SHA-256) blob storage with namespaces per feature, size classes (small/large), multipart, GC of unreferenced blobs, move-between-adapters, per-namespace usage.
- Adapters for 1.0: S3-compatible (AWS, MinIO, R2, GCS interop), local folder (single host / shared mount, with a cross-pod visibility check), Postgres (small class only, hard cap ~25 MB). Azure etc. after 1.0.
- script-packages moves onto it: its own blob store + extension point are removed (no deprecations); `script-packages-store-postgres`/`-s3` become storage adapters; existing stored blobs survive via migrations.
- Ownership of outbound network policy: `outbound-proxy` plugin (renamed in UI to "Outbound network"): proxy (now used by ALL outbound downloads, not only update checks/usage reports), custom CA bundle for TLS-intercepting corporate proxies, mirror rules (URL prefix -> mirror prefix, optional credentials from a secret, per rule test), and a verified download service (pinned SHA-256 + size, streamed, retries) that features use. Offline bundles: export the pinned file list + checksums, upload into storage.
- Smoke test with REAL downloads of a TTS engine artifact and an STT model: via mirror rule, via an HTTP proxy container, into S3 (MinIO) and local folder, then a second backend instance reads it from storage.
