---
"@checkstack/problems-common": minor
"@checkstack/problems-backend": minor
"@checkstack/problems-frontend": minor
"@checkstack/common": minor
---

Add the problems platform: one problem per episode of trouble, with a lifecycle, a permalink page and notifications at its start and end.

- `defineProblemKind` (key, evidence, read gate and recovery time typed from one definition), `defineProblemLinkType` and `defineProblemEvidenceRenderer` in `@checkstack/problems-common`.
- `problemsExtensionPoint` in `@checkstack/problems-backend`: `register(kind, { notify })` returns `{ report, deleteForSubject, findActive }`; `registerLinkType` returns `{ link, unlink, assertReadable, listLinked, deleteForObject }`; `registerMuteSource` returns `{ ended }`; `provideSystemDeletions` deletes a system's problems with it.
- Lifecycle: open, recovering, closed and flapping with the recovery time R, the flap lookback W = max(1 h, 4 R) and the stable time S = max(30 min, 3 R). Reports are serialized per key with an advisory lock and deduplicated on `sourceEventId`; timers are queue jobs with deterministic ids plus a 60 s sweep.
- Notifications go through an outbox written in the same transaction as the state change and dispatched with `FOR UPDATE SKIP LOCKED` and an idempotency key. Mutes: a problem that opens while muted stays silent, "recovered" is sent only when "opened" was, and a mute that ends while it is open sends one "still open".
- Reads (`listProblems`, `getProblemCounts`, `getProblem`, `listProblemKinds`, `listLinkedProblems`) apply each kind's read gate in SQL before pagination. All procedures are AI tools, with a `problems` guidance section.
- Pages: `/problems` (under Incidents), the permalink `/problems/:problemId` (then vs now evidence, timeline, flapping, earlier occurrences, links, header actions slot) and Settings > Platform > Problems (retention, 180 days by default). `ProblemsList` is exported for other plugins' pages.
- `@checkstack/common`: `problems` may mount its settings page under `/settings`.

State lives in the plugin's own Postgres tables (`problems`, `problem_events`, `problem_outbox`, `problem_links`, `problem_source_events`); every read returns the same answer on every pod, and nothing is held in process memory.
