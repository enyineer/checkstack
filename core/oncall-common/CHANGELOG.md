# @checkstack/oncall-common

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/catalog-common@3.0.1
  - @checkstack/problems-common@1.0.1
  - @checkstack/tips-common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Hook ids follow the `<plugin>.<noun>.<event>` convention and every hook declares `version` and `description`.

  BREAKING CHANGES:

  - `oncall.on-call-changed` is now `oncall.on-call.changed`, `voice.speechLibrary.changed` is now `voice.speech-library.changed`, `secrets.changed` is now `secrets.secret.changed` and `automation.target.membershipChanged` is now `automation.target.membership-changed`. Each keeps the old id in `legacyIds`, so deliveries queued under it still reach their consumers; the exported hook constants keep their names, so subscribers through them need no change. Anything that matched on the literal id string (an integration event filter, an automation trigger on the hook id) must use the new id.
  - `automation.entity.changed` and `automation.target.membership-changed` are marked `internal` (plumbing of automation-backend, not a plugin contract).

- fe5dedc: Freeze the on-call provider contracts for 1.0 and add the paging-sync provider extension point. The on-call contracts were never released as 1.0 before this change; the list below is what an author of the pre-release drafts must change. `api-snapshots/oncall.v1.json` was regenerated with `--accept-breaking` (the removed and reshaped procedures below).

  New: paging-sync providers. `pagingSyncProviderExtensionPoint` (`oncall.pagingSyncProvider`) lets a plugin mirror the page lifecycle (opened, escalated, acknowledged, resolved, expired) to an external incident system (PagerDuty, Opsgenie style) and take acknowledgements and resolutions back through host-provided, provider-bound, idempotent callbacks (`PagingSyncInbound`). Delivery is durable and cluster-safe: a Postgres outbox (`page_sync_outbox`), one queue job per event, a row lease, ordered per page and target, retried (8 attempts) with every failure on the row and on the page timeline (`sync_failed`), plus a sweep for lost jobs. The external id and URL of a page are stored in `page_external_links`. Targets (provider, connection, optional service) are managed in the new **Incidents > Paging sync** page and the `listPagingSyncTargets`, `createPagingSyncTarget`, `updatePagingSyncTarget`, `deletePagingSyncTarget`, `listPagingSyncProviders`, `listPagingSyncConnections`, `listPagingSyncServices` and `testPagingSyncConnection` procedures (global policy manage rule). The page detail shows where a page is mirrored and how delivery is going (`PageDetail.syncLinks`).

  BREAKING CHANGES:

  - Schedule provider ids are plugin-qualified (`<pluginId>.<id>`): the built-in provider is `oncall.native` (`NATIVE_SCHEDULE_PROVIDER_ID`, now exported by `@checkstack/oncall-common`, no longer by `@checkstack/oncall-backend-api`) and GoAlert is `oncall-goalert.goalert`. Migration `0004` rewrites `schedules.provider_id` and `external_user_mappings.provider_id` (`native`, `goalert`); ids of unknown providers are left as stored. The built-in provider is recognised by `kind: "builtin"` (only the `oncall` plugin may declare it), not by its id.
  - `scheduleProviderExtensionPoint`: the id is `oncall.scheduleProvider` (was `oncall.schedule-providers`) and `registerScheduleProvider(provider, pluginMetadata)` becomes `register(provider)` on a handle bound to the calling plugin.
  - `ScheduleProvider` is a `RegistryDefinition`: `configSchema` becomes `config: Versioned<T>` (the connection config the host resolves and parses is passed to every method), new `label`, `description`, `icon`, `docsUrl` (`Text`), `kind`, declared `capabilities: { shifts, alerts }` (registration rejects flags that disagree with the methods) and `test({ config })` returning a `ConnectionTestOutcome`. Alerts are no longer detected by the presence of `createAlert`.
  - `listSchedules` and `listShifts` return pages: `{ schedules, nextCursor }` and `{ shifts, nextCursor }` and take a `cursor`; schedules carry optional `description`, `timeZone` and `url`. `createAlert` also receives `severity`, `priority`, `escalationTarget` and `links`.
  - `listScheduleProviders` answers `{ id, kind, label, description?, icon?, docsUrl?, capabilities }` instead of `{ id, external }`; new `testScheduleProvider`. `listProviderSchedules` entries gain `description`, `timeZone` and `url`. `createSchedule` defaults `providerId` to `oncall.native`.
  - Attachments gain `externalPriority` and `externalEscalationTarget` (migration `0005`), passed to the alert hand-off.
  - The `oncall.page.opened` hook carries `source` as an open string: subscribers must ignore a value they do not know. `PageAckVia` gains `external` and the page timeline gains the `sync_failed` event type; clients must ignore event types and `via` values they do not know.
  - A failing alert hand-off is now put on the page timeline (`sync_failed`) instead of only being logged.

- fe5dedc: @checkstack/oncall-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `ACTIVE_PAGE_STATUSES`, `DEFAULT_ESCALATION_TIMEOUT_MINUTES`, `Interval`, `PAGE_STATUS_LABELS`, `isActivePageStatus`, `layerSegments`, `mergeIntervals`, `mergeSegments`, `overlaySegments`, `parseLocalDate`, `restrictionWindows`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

- fe5dedc: A plugin can show its own logo without a core edit (H12).

  BREAKING CHANGES:

  - New `PluginIcon = IconName | { svg: string } | { url: string }`, `pluginIconSchema`, `sanitizeSvg({ svg })` and `isAllowedIconUrl({ url })` in `@checkstack/common`. `RegistryDefinition.icon`, `registryMetaDtoSchema.icon` and every registry, strategy, provider, kind, flow-node, problem-kind, AI tool and automation outcome `icon` field widen from the closed lucide/brand name (or a bare string) to `PluginIcon`; code that read these fields as an icon NAME must handle `{ svg }` / `{ url }` (render with `DynamicIcon`).
  - `DynamicIcon` (`@checkstack/ui`) now takes a `PluginIcon`; `{ svg }` is sanitized and rendered inline, `{ url }` as an `<img>`. `ActionCard`, `ConnectorTypePicker`, `ProviderCard` and `ProviderTypeIcon` icon props are `PluginIcon`.
  - The wire schema of the affected `icon` fields changed from a string to a string-or-object union; `api-snapshots` were regenerated with `--accept-breaking` (RC phase).

### Minor Changes

- fe5dedc: An on-call alert no longer waits for people it could not reach, and you see beforehand who that would be.

  - When no channel outside Checkstack reached anybody of a step, the next step of the escalation policy follows after at most 2 minutes instead of the full time of the step. The timeline of the alert says why. The last step keeps its time.
  - The escalation policy editor and the schedule editor list the people who have no working notification channel: nothing is set up or confirmed, or every channel is switched off. An alert to them only appears in Checkstack.
  - Home has a new coverage gap: the systems whose alerts go, right now, to such a person.
  - Saving an escalation policy no longer fails because the check of its people failed.

  For plugin authors: the service procedure `listUsersWithoutAlertChannel` answers who cannot be reached, and `notifyUsers` accepts `notificationIds` chosen by the caller. A delivery it returns can carry `pending: true`: its outcome is not known yet.

- fe5dedc: On-call alerts reach somebody, and end everywhere, also when something fails on the way.

  - A problem that comes back after it was over, or that is still there when its mute or maintenance ends, alerts the people on call again.
  - When the schedule of a step cannot be read, the next step is alerted instead. Checkstack goes back to the missing step before the alert ends, and keeps trying while nobody else is left.
  - An alert whose first notification failed, and a problem whose alert could not be opened, are found again every minute. One that keeps failing does not hold up the others.
  - With an on-call schedule and no escalation policy, the person on call becomes the responder of a problem also when the schedule could not be read at first.
  - An acknowledge, decline or escalate that arrives while other people are still being notified counts.
  - Raising an alert in GoAlert no longer delays the first notification. An alert that could not be raised or closed there is tried again, is closed where it was raised, and is only called closed when it is. This also covers alerts of a deleted system, and an alert whose raising was given up but that may have arrived there.
  - An acknowledged, resolved or escalated alert and what is told to other tools and automations are stored together, so neither can happen without the other.
  - `notifyUsers` accepts `notificationIds`, for a caller that must know the ids before the messages are sent.

- fe5dedc: The phone call assistant answers faster and tells the right time.

  - It reads the situation of the system, the problem and who is on call before it answers, so most questions take one model request. A read tool takes part by declaring `callAssistantFacts` in its `ai` metadata.
  - It is told the current time, and lookup results say how long ago something happened and the local time of the person called. Set your time zone in the phone channel settings.
  - It no longer adds "Anything else?" to an answer that ends with a question, and it says statuses in natural words.
  - A notification can carry `references` and a `timeZone` for channels that look things up.

- fe5dedc: An escalation policy can choose which problems start an on-call alert: a minimum
  severity and, optionally, only some kinds of problems. The default is every
  problem, so existing policies behave as before. A problem that rises to the
  minimum alerts at that moment, alerts raised by a person or an automation are
  never filtered, and the problem and system pages say when a policy does not
  alert. The problem page has a new notice slot, and `listActiveProblems` also
  returns the problem's kind, its last escalation and when a person took it.
- fe5dedc: New package: the contract of the on-call plugin. Access rules for two team-scopable resources (`oncall.schedule`, `oncall.policy`), the View on-call and Manage on-call capabilities, the RPC contract (`OncallApi`: schedules, layers, overrides, escalation policies, attachments, `whoIsOnCallForSystem` / `ForGroup` / `ForGroups` / `ForTeam`, `listShifts`, `myShifts`), the routes under Incidents > On-call, a welcome-tour chapter, and the PURE resolution shared by backend and frontend: layered rotations with weekly restriction windows and DST-correct handoffs, overrides, the system > group > owning-team attachment precedence and the escalation chain.
- fe5dedc: Close the on-call leftovers before 1.0. BREAKING CHANGES: `createPolicy` and `updatePolicy` return `{ id, warnings }`, `Attachment` carries `hasServiceSecret`, `Page` carries `notifiedMe`, and `updateSchedule` accepts `providerId`.

  Security: naming a secret as an attachment's alert service key now follows the secrets platform's use rule (a service, the global schedule manage rule or `secrets.secret-reference.operate`, inside the caller's secrets read scope, and the secret must exist); a team manager can no longer send an arbitrary secret to an external alert API. Only a schedule whose provider can raise alerts takes one. New `listUsableServiceSecrets` and a service key picker in the attach editor.

  A person you page may acknowledge that page without the operate rule (`acknowledgeNotifiedPage`, used first by the chat button and the phone key); the policy editor and the save warn about people a policy reaches who lack the page operate rule. A policy may only name people the caller may read (user directory boundary). Expired pages close the external alert, and an incident resolving or being deleted resolves its pages. The policy editor has a call-flow picker per level, read through the voice contract. A mirrored schedule can be moved to another connection, schedule or external provider, and the verified-email index pages through every user.

  State and scale: no new state; pages, timeline events and attachments stay Postgres rows, and every read answers the same on every pod.

- fe5dedc: Adds the external-provider procedures to the on-call contract (`listScheduleProviders`, `listProviderConnections`, `listProviderSchedules`, `listExternalPeople`, `setExternalUserMapping`) and their schemas. Setting a mapping needs the global manage rule, because a mapping is shared by every schedule on the same provider connection.
- fe5dedc: Paging contracts: the pure escalation state machine (`planOpen`, `planFrom`, `transition`), page and timeline schemas, hooks (`oncall.page.*`, `oncall.on-call-changed`), the `listPages`, `getPage`, `pageSystem`, `acknowledgePage` and `resolvePage` procedures, the page access rules and the Respond to pages capability, the Pages routes, `externalServiceSecret` on attachments and `unknownReason` on who-is-on-call answers.
- fe5dedc: On-call now speaks about alerts and steps, and tells somebody who was just woken up what matters first.

  - An on-call page is an "on-call alert", an escalation level is a "step", and "Paging sync" is "Sync with other tools". The menu reads "On-call schedules", "On-call alerts", "Escalation policies" and "Sync with other tools". Routes, procedures, events and stored data keep their names, and the old words still find the pages in the search.
  - "Alert the people on call" asks first, names the person, the system and who is next, and writes the reason under the button when it cannot be used.
  - Everyone an alert was sent to can acknowledge it on its page, also without the right to respond to other alerts. Before, that worked only from a notification or a phone call.
  - An alert says "Step 2 of 3", when the next step is alerted and who is handling it, right under its title. The problem, the incident and the escalation policy are links with their names. Open alerts come first in the list.
  - The times under "If nobody answers" and in the policy editor count from the start, so they always grow. A step with nobody to alert is named as skipped.
  - The list of schedules and the page of a schedule show who is on call now. The new read `whoIsOnCallForSchedules` answers for up to 200 schedules at once and says when a tool could not be reached, instead of "nobody".
  - A layer without people says "Nobody yet". Handoffs and windows use the 12 or 24 hour clock of the reader, time zones are named by city, and overrides are shown in the reader's own time zone.
  - The timeline shows 14 whole days up to the edge of its box and marks now.
  - Long names no longer push cards off a phone, and errors no longer show raw server texts.

- fe5dedc: Close the remaining on-call and voice open items.

  - Policy warnings are judged per attached system: a person with a team Responder grant is only exempt from the "cannot operate pages" warning when the grant covers a system the policy is attached to (a system attachment, the member systems of a group attachment, the systems a team attachment's team owns or edits). A Responder grant on an unrelated system no longer silences it. A policy attached to nothing yet falls back to a grant on any system. `previewPolicyWarnings` takes an optional `policyId` (additive) and the policy editor passes it.
  - The container CPU limit follows `/proc/self/cgroup` (cgroup v2 `0::/path`, cgroup v1 `cpu` / `cpu,cpuacct`) and walks up the parents, using the tightest quota; it falls back to the cgroup root.
  - Speech pod reports: every heartbeat deletes reports older than the TTL, and a pod removes its own report on graceful shutdown (platform shutdown hook).
  - GoAlert protocol IT covers a schedule with an override (replace and add) next to the existing multi-rotation and time-restricted rule coverage.

  State and scale: speech pod reports stay in the shared platform config table; nothing new is pod-local. No breaking changes.

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

  `ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

  `bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

  BREAKING CHANGES:

  - `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
  - `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
  - ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
  - ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
  - ai-common: new `getToolTitles` RPC (`ai.chat.use`).

- fe5dedc: Pressing a key in an on-call phone call can now send the page on, and the outcome cards of a call flow are real end cards. `voice.action` has three variants shown as distinct cards: **Acknowledge** (takes the page), **Escalate** (new: moves the page to its next escalation level right away; at the last level the policy's usual end applies, repeat or expire; people still reached at the earlier level can still acknowledge) and **Decline** (only recorded; the level's timer decides, exactly as before). Behaviour is the meaning of the card, never a setting of it. The outcome cards are terminal: they have no `done` output and end the call after their confirmation text. The built-in default flow now reads "Press 1 to acknowledge, press 2 to escalate to the next person, press 9 to repeat", with 2 leading to Escalate and no answer to Hang up; flows already stored are not replaced.

  Oncall records "declined on a phone call" and "asked to escalate on a phone call" on the page timeline and shows "Escalated to level 2: Name asked on a phone call". Simultaneous Escalate presses on any pods escalate exactly once (one conditional update claims the page's timer). New hook `oncall.page.declined` and automation trigger "Page declined"; `oncall.page.escalated` gains an optional `reason` (`timeout` or `requested`); the call outcome `escalate` is new on `voice.call.finished`. The migrations add `page_events.notification_id` (nullable, unique per event type) so a call maps back to its page, and rewrite stored call flows (see below).

  BREAKING CHANGES:

  - `voice.action` no longer has a `done` output (`VOICE_NODE_PORTS.action` is empty, `PORT_DONE` is unused) and `ActionKind` gains `escalate`; `CALL_OUTCOMES` and `PAGE_EVENT_TYPES` gain `escalate`, `declined` and `escalate_requested` (exhaustive switches need new cases).
  - Migration `0009_outcome_cards_terminal` converts stored flows: Say cards and a Hang up that followed an outcome card are folded into its confirmation text and removed, which is exact for fixed texts reached only from there. An outcome card that led on to a question, a Pause, an assistant-written Say or a Say shared with other outputs now ends the call after its own confirmation (the decision is unchanged; a notice names the flow).

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: The assistant asks before it tests something or takes something away.

  - Tools that contact an address you did not configure, or that run code the assistant wrote, are no longer "reads" that run without a question: trying a health check draft, testing a connection, a sign-in method, a phone provider or a telemetry source, probing a URL and testing a script now show a card in approve mode. The assistant reads the outcome after you approve and continues with your question.
  - A health check test that uses a stored secret, runs a script or tries a change to a saved check always needs your yes, also in auto mode.
  - Changes that delete data, take access away or install code always need your yes, for example replacing a user's roles, shortening how long data is kept, installing a plugin or a script package, and replacing a secret's value. They are not available to unattended AI actions or to MCP connections limited to "Create and change".
  - Plugin authors can mark single inputs of a tool this way with `destructiveWhen` on the `ai` metadata, built with `whenInput` from `@checkstack/common`; `aiCallEffect` gives the effect of one call. `defineSettings` accepts an `effect` for its update tool.
  - An AI action in an automation no longer has the "Probe a URL" tool.

- fe5dedc: Keep on-call schedules correct when the clocks or the people change.

  - Shifts of 8 or 12 hours (any length that divides a day evenly) hand over at the same times of day in summer and winter.
  - Deleting a person no longer changes who is on call now: the running shift stays with the same person, and the others follow in the same order. A deleted team is taken out of escalation policies, also when it was deleted before this version.
  - The team that owns a schedule or policy gets a message when a deleted person or team was part of it, including when a rotation has nobody left or a step alerts nobody.
  - An override counts from the moment it starts, whatever the time zone of the server.
  - After saving a schedule or an escalation policy, the editor treats the saved version as the current one: Discard returns to it, and it no longer asks about unsaved changes.
  - Clearing the time zone of a schedule no longer breaks the editor.

- fe5dedc: The phone assistant answers reliably with models that think before they answer, and sounds more natural.

  - The model now hands over its answer with a tool call, so its thinking is never read to the person or taken as a decision. A model or server that does not call it is asked once more, and narration is never spoken.
  - It answers normal questions like a colleague (what else is affected, who else is on call, what an error means, what to check first, small talk), says general knowledge as such, asks back when unclear, and looks things up without an extra step. A read tool can set `callAssistantFirst` for that. Answers may be 45 words long, and a step answers up to 30 questions.
  - "Anything else?" is said once per call. A technical failure is no longer announced as "I don't have an answer"; "I did not understand" and "something went wrong" are different sentences.
  - Every assistant turn keeps details: model, requests, HTTP status and the provider's own message, lookups, what the model wrote and why it was not spoken. Only the person called can read them.
  - New "Try the conversation" in the call flow builder and `voice.tryConversation`, which run a listen step's conversation without a phone call.
  - A reply may use up to 1500 tokens instead of 400.
  - The builder's preview writes in the flow's language instead of always in English.

- fe5dedc: The assistant's confirm cards name records instead of showing their ids. This covers every write tool: a missing record, or one you may not read, reads "Unknown <thing>". Incidents are named by reference and title, also in pickers and team grants.

  A plugin can declare `ai.names` on a write procedure for id fields the platform cannot name by itself.

- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- fe5dedc: Alerting somebody on call says naturally who is next ("Alex is alerted again, together with Sam"). The line for "now" no longer crosses the names in the schedule. The button says "New on-call schedule" everywhere.
- fe5dedc: Secrets, tokens and URLs are "replaced" everywhere; "rotate" is gone from messages and API descriptions. A refusal to use a secret names the permission as it is called on the role page and says who can help. `@checkstack/secrets-common` exports `SECRET_USE_PERMISSION_NAME` and `secretUseHint` for that text.
- fe5dedc: Fix three on-call and voice UI wording bugs. The escalation policy editor now shows the name of every saved person target (`getPolicy` returns a `people` list resolved in one lookup; a deleted user shows "Unknown person", schedules and teams never fall back to a raw id). The page timeline words acknowledgements like the pages list ("acknowledged on a phone call") instead of printing the raw source. The speech library badge for engines that run on your servers now reads "Runs on your servers" so it no longer contradicts the "Not installed" status.
- fe5dedc: An update changes only the fields it receives.

  Changing one setting of a log, metric or trace stream, an SLO, an anomaly rule, a health-check assignment, a status page theme, the script sandbox policy and several other settings through the API, the assistant or a form could reset fields the caller had not sent to their defaults. Every update now leaves an omitted field as it is, at every depth. Stored data is unchanged.

  For plugin authors: `partialUpdate(schema)`, `mergePartialUpdate({ schema, current, update })` and `wholeValue(schema)` in `@checkstack/common` build and apply an update input.

  BREAKING CHANGES:

  - `defineSettings` has no `update` mode any more: the update procedure always merges the fields it receives. Remove `update: "merge"` or `update: "replace"`.

- fe5dedc: Clearer failures, and small fixes to what plugins build on.

  - A failed database query is logged with its reason, and a rejected request names the field that was wrong.
  - A system's Overview no longer stays blank for eight seconds because of one card that does not report its state.
  - Switching the cache backend is saved before it takes effect, so a failed save leaves every server on the old one.
  - A readiness probe that hangs is reported as failed after five seconds.
  - The id of a request (`x-correlation-id`) follows it into other plugins. An id that is not a plain token of at most 128 characters is replaced.
  - Refreshing a read you may not see, or that is switched off, sends nothing.

  BREAKING CHANGES:

  - `instanceAccess: { by: "id", param }` is now `{ by: "id", idParam }`, the name every other mode uses.
  - `useInitOnceForKey` takes one object: `{ value, key, onInit }`.
  - `<Tip>` and `<TipBanner>` require `gate`.
  - `CORRELATION_ID_HEADER` is exported by `@checkstack/common`, not `@checkstack/backend-api`.
  - `enabled` of a gated query is a boolean; a function never worked.
  - A `clear` problem report no longer needs `severity`.

- fe5dedc: Second plain-language and layout pass: the call flow list names the owning team ("Team: Payments", "Default for Payments") and wraps long names, a call step that loops back to itself reads "Repeats this step" instead of drawing a box around the card, flow editor units sit beside their fields, the problem list is a card and the language switch is labelled, the On-call pages empty state offers to set up an escalation policy (the page and its menu entry are now "On-call pages"), skill chips say "Built-in" and what a skill is used by, the assistant's example prompts wrap on phones, the automation event data scrolls instead of clipping, and the Artifacts state filter matches the Runs filter.

  The voice provider settings view now lists which secret fields hold a stored value (`storedSecretFields`), so a fresh SIP provider no longer claims a password is already stored. The notifications inbox shows unread conversations next to the total, styles its action links as links and no longer paints the delete button red on every card.

- fe5dedc: The tour finds every menu entry it points at, also while you are in Settings, where the Settings list stands in the place of the main menu. A chapter opens at its first step, and the panel scrolls the active step into view. Each step has one button, and only the one to do next is highlighted. The list starts with the chapters that fit you best; the rest is under "All chapters". The steps use plain words. The checklist on Home stays away while it is not known what is done.

  New in `@checkstack/frontend-api`: `PANEL_SCROLL_ATTRIBUTE`, which marks the scroll area of the right panel.

- fe5dedc: Follow the id rules and the shared state helpers of the plugin runtime. No change in behavior.
- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

- fe5dedc: Read procedures that the AI call assistant used to reach through its plugin allowlist now declare `callAssistant: true` in their contract `ai` block (opt-in, no behaviour change except `oncall.listUsableServiceSecrets`, which a call no longer offers: a phone call has no business listing secret names).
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
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/common@1.0.0
  - @checkstack/catalog-common@3.0.0
  - @checkstack/problems-common@1.0.0
  - @checkstack/tips-common@1.0.0
