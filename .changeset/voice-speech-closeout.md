---
"@checkstack/voice-common": minor
"@checkstack/voice-backend-api": minor
"@checkstack/voice-backend": minor
"@checkstack/voice-frontend": minor
"@checkstack/voice-sip-backend": minor
"@checkstack/voice-twilio-backend": minor
"@checkstack/ai-backend": minor
---

Voice calls: AI cost controls, a choice of speech model, time budgets per step and multi-pod speech.

Contract changes inside the unreleased voice packages (nothing published breaks): `CallConversationEngine.isAvailable({ connectionId })`, `compose` and `respond` take the chosen `connectionId`, and the engine gained `listConnections()`; `SpeechTranscriber.transcribe` takes an optional `timeoutMs`; compiled `listen` steps carry `transcribeSeconds` and `assistantSeconds`, compiled assistant `say` steps carry `budgetSeconds` (defaults keep an older compiled call readable); `getSpeechRecognition` returns a list of `models` with `selectedModelId`, `cpuCount` and a per-model `recommended` flag instead of one `model`; new RPCs `removeSpeechModel`, `getAssistantSettings` and `setAssistantSettings`; `previewAssistantText` accepts the step's `budgetSeconds`. A page with `callFlowId` now plays that flow.

- **AI connection for calls**: a new setting, Settings > Organization > Voice calls > Assistant, picks the one AI connection that assistant-written speech and assistant-mode listen steps use. Calls no longer take "the first connection": with none chosen (or a deleted one) the assistant is off and calls speak their fixed texts.
- **Spend caps and tool budgets**: calls are metered like chat, for the person called. The connection's per-user spend cap is enforced before each request and the tokens of every finished model step (also of a run cut off by a time budget) are written to the shared `ai_spend` ledger; the per-user tool budget is checked before the run and before every tool call, and a breach ends the run; one request writes at most 400 output tokens per step. The three limits are required dependencies of the call assistant.
- **A plain "yes" no longer costs an AI request on Twilio**: the Twilio webhook asked the assistant about every spoken answer; it now matches the step's phrases first, like every provider (`understandSpeech`).
- **Speech models**: `whisper-base.en` (148 MB, about 3 times faster, for servers with 1 or 2 cores) next to `whisper-small.en` (488 MB), both pinned by commit and SHA-256; the settings page recommends one for the server's CPU count, can switch between them and has **Remove the model**. Measured latencies are in the voice platform developer guide.
- **Time budgets per step**: `budgetSeconds` for assistant-written speech (default 4 s), `transcribeSeconds` (default 10 s, was a fixed 25 s) and `assistantSeconds` (default 6 s) for listen steps, editable in the builder; the preview is held to the step's budget.
- **Several pods**: the chosen model is shared platform config; each pod keeps its own copy of the file, downloads it by itself when it lacks it (also a pod that joins later, a failed attempt is retried after 5 minutes) and deletes the files of a model nobody chose. A shared volume needs no change. State and scale: the file and the progress of a download are pod-local by design (the file is what the pod's whisper process opens), the decision is shared, so a call on any pod transcribes once that pod has its copy.
- Form hints for the SIP and Twilio provider settings (durations with units, labelled choices).
