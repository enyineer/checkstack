# @checkstack/oncall-backend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/automation-backend-api@1.0.1
  - @checkstack/automation-common@1.0.1
  - @checkstack/backend-api@1.0.1
  - @checkstack/cache-utils@1.0.1
  - @checkstack/catalog-backend-api@1.0.1
  - @checkstack/catalog-common@3.0.1
  - @checkstack/command-backend-api@1.0.1
  - @checkstack/incident-common@2.0.1
  - @checkstack/integration-backend-api@1.0.1
  - @checkstack/notification-backend-api@1.0.1
  - @checkstack/notification-common@2.0.1
  - @checkstack/oncall-backend-api@1.0.1
  - @checkstack/oncall-common@1.0.1
  - @checkstack/problems-common@1.0.1
  - @checkstack/secrets-common@1.0.1
  - @checkstack/tips-backend-api@1.0.1
  - @checkstack/triage-backend-api@1.0.1
  - @checkstack/triage-common@1.0.1
  - @checkstack/voice-backend-api@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Automations are held to the access of their service account everywhere.

  The built-in steps for incidents, maintenances, health checks, dependencies, systems and problems now check that the service account may change the object they work on. An event only starts or resumes an automation when the account may read what the event is about, and conditions treat state it may not read as unknown. An automation whose service account was deleted no longer runs. The failed step, or **Check an event** on the automation, names the missing permission. When the access cannot be read for a moment, the event is tried again instead of being dropped.

  BREAKING CHANGES:

  - A step fails when the service account may not change the object. Give the account the matching permission, or give its team a role on the object. An object marked private needs the team role.
  - An event starts nothing when the service account may not read what it is about, for example one of the systems it names. Give the account read access to them.
  - The Jira issue triggers need `integration-jira.search_issues.read` on the service account. Add the permission to search Jira issues to one of its roles.
  - An automation whose service account was deleted stops. Pick another account under **Run as**.
  - The triggers for a failed health check and for a numeric threshold need read access to the health check as well as the system. The collected `result` is only part of the event when the account may manage the health check.
  - The SLO weekly digest trigger needs `slo.slo.read`, and lists only systems and objectives the account may read.
  - The on-call changed trigger needs read access to the schedule, and the on-call alert triggers need `oncall.page.read`.
  - The problem triggers need what reading the problem needs: the access rule of its kind or a team role on the object it is about, and read access to its system when it has one.
  - The triggers for the start and end of a maintenance window need read access to the maintenance as well as its systems.
  - The anomaly triggers, and conditions on the state of an anomaly, need `anomaly.anomaly_feed.read`.
  - The SLO achievement trigger needs `slo.slo.read`, or a team role on the system.

- fe5dedc: Every registry is built on the owned registry: duplicate ids throw naming both plugins, spoofed namespaces are rejected where contributors pass qualified ids (embed, status-page, command, problems, tips, dashboards), and an uninstalled plugin's contributions are removed.

  BREAKING CHANGES:

  - A duplicate registration now throws instead of overwriting or keeping the first (queue and cache backends, secret backends, storage adapters, auth strategies, readiness probes, satellite capabilities, status-page widgets, voice engines, AI system scope, health-state provider, template filters).
  - Integration providers implement `testConnection({ config })` and return `ConnectionTestOutcome`.
  - Registry classes take `{ ..., owner }` object arguments; the extension point handles are unchanged.

### Minor Changes

- fe5dedc: An on-call alert no longer waits for people it could not reach, and you see beforehand who that would be.

  - When no channel outside Checkstack reached anybody of a step, the next step of the escalation policy follows after at most 2 minutes instead of the full time of the step. The timeline of the alert says why. The last step keeps its time.
  - The escalation policy editor and the schedule editor list the people who have no working notification channel: nothing is set up or confirmed, or every channel is switched off. An alert to them only appears in Checkstack.
  - Home has a new coverage gap: the systems whose alerts go, right now, to such a person.
  - Saving an escalation policy no longer fails because the check of its people failed.

  For plugin authors: the service procedure `listUsersWithoutAlertChannel` answers who cannot be reached, and `notifyUsers` accepts `notificationIds` chosen by the caller. A delivery it returns can carry `pending: true`: its outcome is not known yet.

- fe5dedc: Phone calls about alerts are reported as they really ended, and more of them get through.

  - The delivery log and the timeline of an on-call alert show whether somebody picked up the phone, with the reason when nobody was reached. Before, a call counted as delivered as soon as it was queued.
  - A call that finds the line busy, or that the phone provider cannot place, is made again up to two times.
  - A call that was not needed anymore is described as such in the API: `getDeliveryAttempts` returns it as `success` with the reason in `errorMessage`.
  - A phone gets one call at a time. Several alerts for the same person are announced in one call instead of ringing one after the other.
  - A waiting call is not made when somebody already took care of the alert, or when it could not start within 15 minutes. The other alerts of that call still get theirs. A call whose job was lost is queued again.
  - An on-call alert uses the default call flow of the team that owns the system.

  For plugin authors: a notification channel may answer `pending: true` and report the outcome later through `deliveryReportServiceRef`; `DirectAcknowledgeService.isStillNeeded` and the optional `isStillNeeded` of an acknowledge action say whether an alert is still open; `NotificationPayload.teamId` names the responsible team; `voice.call.finished` carries `detail` and `willRetry`, and the status `not_needed` for a call that was not placed because the alert was already taken care of.

- fe5dedc: The phone call assistant answers faster and tells the right time.

  - It reads the situation of the system, the problem and who is on call before it answers, so most questions take one model request. A read tool takes part by declaring `callAssistantFacts` in its `ai` metadata.
  - It is told the current time, and lookup results say how long ago something happened and the local time of the person called. Set your time zone in the phone channel settings.
  - It no longer adds "Anything else?" to an answer that ends with a question, and it says statuses in natural words.
  - A notification can carry `references` and a `timeZone` for channels that look things up.

- fe5dedc: Each person chooses what each of their notification channels receives.

  Under Settings > Personal > Notification settings, every channel card now has **What to send here**: on-call alerts only, or also everything you follow, with a minimum importance and a switch for the message that something is over. On-call alerts, test messages and account messages are never left out, and the bell shows everything.

  **This changes what happens after the upgrade:** the phone call channel starts on on-call alerts only, also for people who already use it. A followed problem, incident or maintenance no longer calls anybody until that person widens their phone channel. Nothing has to be done. "Nobody answered an on-call alert", sent to the owning team, still reaches the phone. All other channels behave as before.

  For plugin authors: a strategy may declare `defaultFilter`, and `notifyFollowers` / `notifyUsers` accept an optional `stage` (`opened`, `update`, `over`) that says whether a message is a recovery. `notifyUsers` also accepts `onCall` for a normal message about an on-call alert. `problemMessageStage` in `@checkstack/problems-common` gives it for a problem kind.

- fe5dedc: On-call policy warnings count team Responder grants. A person a policy reaches is no longer reported as unable to operate pages when they hold a team grant at the operate level (Responder or higher) on a system, not only when they hold the global page operate rule. The check is by type (`auth.hasAnyTypeGrant` with action `operate`), because a policy being written is not attached to systems yet; `policy-warnings.test.ts` pins a global holder, a team Responder and neither.

  No breaking changes.

- fe5dedc: Automations, on-call schedules and escalation policies, call flows and secrets announce `core.resource.created`, `updated` and `deleted` from every write path.

  - Automations: the one write path (RPC, AI, GitOps, templates) announces; enable and disable is an `updated` of `status`; the boot migrations (webhook subscriptions, definition upgrades) announce the rows they write. `AutomationWrites` gains `toggle`, and `createAutomationWrites`, `runWebhookSubscriptionMigration` and `runDefinitionUpgradeMigration` take an `emitHook`.
  - On-call: schedule and policy writes, overrides and attachments (an `updated` of the linked schedule and policy) and the user, team, system and group cleanups announce.
  - Voice: call flow create, update and delete announce, including the default flow a write displaced.
  - Secrets: created, rotated (`updated` of `value`), policy updates and deletes announce the secret name, never a value.

- fe5dedc: An escalation policy can choose which problems start an on-call alert: a minimum
  severity and, optionally, only some kinds of problems. The default is every
  problem, so existing policies behave as before. A problem that rises to the
  minimum alerts at that moment, alerts raised by a person or an automation are
  never filtered, and the problem and system pages say when a policy does not
  alert. The problem page has a new notice slot, and `listActiveProblems` also
  returns the problem's kind, its last escalation and when a person took it.
- fe5dedc: New plugin: on-call schedules, rotations, overrides, escalation policies and attachments to systems, groups and teams.

  State and scale: everything lives in Postgres tables owned by the plugin (`schedules`, `schedule_layers`, `layer_participants`, `schedule_overrides`, `escalation_policies`, `escalation_levels`, `escalation_level_targets`, `attachments`); every read resolves from them, so every pod answers the same. Shifts of an external schedule are cached on the shared platform cache for one minute, never in process memory. Nothing is duplicated: the owning team is a relation tuple in the auth plugin.

  The first migration turns every system with user contacts labelled "on call" into a native schedule with one always-on layer (all of those people on call together), a one-level escalation policy and a system attachment. Contacts are not touched; the migration is a no-op on a fresh database and verified on a populated one against the real catalog migrations.

  The plugin contributes the "You are on call for X" My tasks source (moved from the catalog; it now reads schedules, not contact labels), cleans up after deleted systems, groups, teams and users, and registers a welcome-tour chapter and command-palette entries.

- fe5dedc: Close the on-call leftovers before 1.0. BREAKING CHANGES: `createPolicy` and `updatePolicy` return `{ id, warnings }`, `Attachment` carries `hasServiceSecret`, `Page` carries `notifiedMe`, and `updateSchedule` accepts `providerId`.

  Security: naming a secret as an attachment's alert service key now follows the secrets platform's use rule (a service, the global schedule manage rule or `secrets.secret-reference.operate`, inside the caller's secrets read scope, and the secret must exist); a team manager can no longer send an arbitrary secret to an external alert API. Only a schedule whose provider can raise alerts takes one. New `listUsableServiceSecrets` and a service key picker in the attach editor.

  A person you page may acknowledge that page without the operate rule (`acknowledgeNotifiedPage`, used first by the chat button and the phone key); the policy editor and the save warn about people a policy reaches who lack the page operate rule. A policy may only name people the caller may read (user directory boundary). Expired pages close the external alert, and an incident resolving or being deleted resolves its pages. The policy editor has a call-flow picker per level, read through the voice contract. A mirrored schedule can be moved to another connection, schedule or external provider, and the verified-email index pages through every user.

  State and scale: no new state; pages, timeline events and attachments stay Postgres rows, and every read answers the same on every pod.

- fe5dedc: External schedule providers: a schedule's provider now receives the resolved config of the integration connection it points at (secrets resolved by the secrets platform, never logged), and a missing or foreign connection is a clear error. People of an external schedule become Checkstack users by a manual mapping (new table `external_user_mappings`, migration 0001, cleared when a user is deleted), else by verified email; the mapping is applied after the shared-cache read so an edit takes effect on the next read. New procedures `listScheduleProviders`, `listProviderConnections`, `listProviderSchedules`, `listExternalPeople` and `setExternalUserMapping`. Depends on `@checkstack/integration-backend`.
- fe5dedc: Paging, escalation and responders. A page (open, acknowledged, resolved, expired) opens when a problem opens on a system whose effective attachment has an escalation policy, or when someone or an automation pages the system; one active page per system and problem. Each level is sent as a critical page (`urgency: "page"`, bypassing quiet hours and digests) with an Acknowledge action and the level's call flow, then escalates on a delayed queue job, repeats the chain and expires, telling the owning team. Acknowledging (page, chat button, phone key, Home) stops it and makes the person the problem's responder; a closing problem resolves its pages. Hook-backed automation triggers (on-call changed, page opened/acknowledged/escalated/expired) and actions (page on-call, assign problem to on-call). Optional alert hand-off to external providers through a secret reference.

  State and scale: pages, their timeline and the on-call baseline are Postgres rows (migrations 0002 and 0003); steps are idempotent delayed jobs that re-read the page, transitions are status-guarded updates, a minutely sweep re-arms lost timers, and the on-call-changed baseline is a compare-and-set, so every pod answers the same.

  Also: attaching a schedule or policy needs read access to it, a team attachment needs management of the team, a policy may only name readable schedules and teams, who-is-on-call hides a private schedule's name, a schedule whose provider is missing answers unknown with a reason instead of failing the view, migrated schedules get the system's owning team at boot, and the page step job ids contain no colon.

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

- fe5dedc: Home on a fresh instance no longer stacks a "No systems yet" banner on top of the Get started checklist: the checklist's first step carries that ask while it is on the page, and the banner returns once the checklist is dismissed. The Scope switch now sits in the content column so its right edge lines up with the cards. Follow-up and on-call tasks say "View system" like every other row action.
- fe5dedc: Nobody is told about the past after a downtime or an upgrade.

  Work that was due while no instance ran, or that an earlier release left in Redis, used to run whenever it was found. Now messages, on-call pages and automations about something more than an hour old are left out (a phone call after 15 minutes, "recovered" and held digests after a day). Cleanups and syncs always run. A problem that is still there is reported as soon as a check confirms it. Automation runs whose next step is that late end as failed and say why. The queue page shows what was left out in the last week.

  BREAKING CHANGES:

  - `staleAfterSeconds` is required on `registerWorker`, on `onHook` and `eventBus.subscribe` with `mode: "work-queue"`, and on `onEntityChanged` with work-queue delivery. Use `OUTWARD_STALE_AFTER_SECONDS` for work that tells somebody or starts something, `"never"` for cleanups.
  - A queue backend sets `dueAt` on `QueueJob` and `PendingJob`. Keep it across retries and moves.
  - Implementations of `QueueManager` add `recordSkippedJob` and `listSkippedJobs`.

- fe5dedc: Pressing a key in an on-call phone call can now send the page on, and the outcome cards of a call flow are real end cards. `voice.action` has three variants shown as distinct cards: **Acknowledge** (takes the page), **Escalate** (new: moves the page to its next escalation level right away; at the last level the policy's usual end applies, repeat or expire; people still reached at the earlier level can still acknowledge) and **Decline** (only recorded; the level's timer decides, exactly as before). Behaviour is the meaning of the card, never a setting of it. The outcome cards are terminal: they have no `done` output and end the call after their confirmation text. The built-in default flow now reads "Press 1 to acknowledge, press 2 to escalate to the next person, press 9 to repeat", with 2 leading to Escalate and no answer to Hang up; flows already stored are not replaced.

  Oncall records "declined on a phone call" and "asked to escalate on a phone call" on the page timeline and shows "Escalated to level 2: Name asked on a phone call". Simultaneous Escalate presses on any pods escalate exactly once (one conditional update claims the page's timer). New hook `oncall.page.declined` and automation trigger "Page declined"; `oncall.page.escalated` gains an optional `reason` (`timeout` or `requested`); the call outcome `escalate` is new on `voice.call.finished`. The migrations add `page_events.notification_id` (nullable, unique per event type) so a call maps back to its page, and rewrite stored call flows (see below).

  BREAKING CHANGES:

  - `voice.action` no longer has a `done` output (`VOICE_NODE_PORTS.action` is empty, `PORT_DONE` is unused) and `ActionKind` gains `escalate`; `CALL_OUTCOMES` and `PAGE_EVENT_TYPES` gain `escalate`, `declined` and `escalate_requested` (exhaustive switches need new cases).
  - Migration `0009_outcome_cards_terminal` converts stored flows: Say cards and a Hang up that followed an outcome card are folded into its confirmation text and removed, which is exact for fixed texts reached only from there. An outcome card that led on to a question, a Pause, an assistant-written Say or a Say shared with other outputs now ends the call after its own confirmation (the decision is unchanged; a notice names the flow).

- fe5dedc: Deleting a connection says what uses it.

  - The question lists the automations, on-call schedules, synced tools and voice calls that use the connection, by name: "3 automations and 1 on-call schedule use it and stop working." It names only what you may see and counts the rest. When that cannot be read, it says so.
  - New read `integration.getConnectionUsage`, also for the assistant and other AI tools.
  - New extension point `integration.connectionUsage` (`connectionUsageExtensionPoint`): a plugin that stores connection ids reports its uses.
  - A provider can say what uses its connections with `usedBy` (default "Automations"). GoAlert says "On-call schedules" instead of promising automations.
  - A connection says **Not tested yet**, **Working** or **Not working** with the reason.

  BREAKING CHANGES:

  - `IntegrationProviderInfo` has the new required field `usedBy`. Add it where you build such entries yourself, for example in test data. A provider definition may leave `usedBy` out and then says "Automations".

- fe5dedc: Freeze the notification channel contract for 1.0. The contract moves into the new `@checkstack/notification-backend-api` package: a channel (or any plugin contributing to notifications) depends on it instead of on the whole `@checkstack/notification-backend` plugin, which now exports only its plugin.

  BREAKING CHANGES:

  - `@checkstack/notification-backend` no longer exports anything but its default plugin. `notificationStrategyExtensionPoint`, `notificationAudienceExtensionPoint`, `notificationFollowExtensionPoint`, `notificationResourceAccessExtensionPoint`, `directAcknowledgeServiceRef`, `notificationHooks`, the rich-message helpers (`toRichNotification`, `truncateText`, ...), `postJson`, the webhook egress guards and the markdown converters now come from `@checkstack/notification-backend-api`. The notification types, `defineNotificationStrategy` and the acknowledge and resource-access extension points are removed from `@checkstack/backend-api`.
  - `NotificationStrategy.contactResolution` is open: the closed variant `auth-provider` (which silently behaved like `auth-email`) is removed, and `{ type: "custom", resolve({ user, preference }) }` lets a channel supply the resolution itself. The requirement is part of the type: `oauth-link` requires `oauth`, `identity` requires `personal`.
  - A strategy declares `messageFormat` (required): the open `NotificationMessageFormat` contract (`markdownMessageFormat`, `plainTextMessageFormat`, `htmlMessageFormat`, or its own). `renderSubjectsAsMarkdown({ linkStyle })` and `SubjectLinkStyle` are replaced by `renderSubjectsAsMarkup({ syntax })` in `@checkstack/notification-common`; `markdownToSlackMrkdwn`, `escapeSlackText`, `escapeDiscordText` and `DISCORD_NO_MENTIONS` move into the Slack and Discord plugins. `markdownToHtml`, `markdownToPlainText` and `sanitizeEmailHtml` take an object argument.
  - Capabilities are declared, not inferred from which optional members exist: `capabilities: { digest, interactions, connectionTest, team, personal, oauth, threads, images, urgentPage, requiresPublicBaseUrl, maxBodyLength }`. `defineNotificationStrategy` rejects a flag with no member and a member with no flag. `ErasedNotificationStrategy.definition` is removed.
  - `StrategyOAuthConfig` takes typed objects and may be async: `client({ config })`, `endpoints({ config })`, `parseTokenResponse({ response })` (returns `{ externalId, displayName?, accessToken?, refreshToken?, expiresInSeconds? }`) replace `clientId`, `clientSecret`, `authorizationUrl`, `tokenUrl` and the four `extract*` functions. The unused `encodeState`, `decodeState`, `buildAuthUrl` and `refreshToken` options are removed, as is `createOAuthHandler` and its config types from `@checkstack/backend-api` (the signed-state helpers stay).
  - `NotificationStrategyRegistry.register(strategy, pluginMetadata)` is replaced by `forPlugin({ plugin }).register({ strategy })`; `getStrategy`, `getStrategiesForUser` take an object. A strategy may declare `access: { description, unrestricted }` for its synthesized access rule.
  - `adminInstructions`, `userInstructions`, a team destination's `instructions` and `label`, and `NotificationAcknowledgeAction.label` and its result `message` are `Text` (instructions may be a function of the public base URL).
  - `NotificationAcknowledgeAction.paramsSchema` becomes `params: Versioned<TParams>`: the params are stored with the button for up to a week, so they carry a schema version (new column `notification_interaction_actions.params_version`, default 1; existing handles keep working).
  - `NotificationAudienceSink` gains a required `id` (qualified with the plugin id; claims and logs are keyed by it) and `deliver({ event, signal })` returns an optional `{ delivered }`. Audience dispatch claims move from the sink's resource type to its qualified id (a data migration carries the status-page sink's pending claims over). `AudienceSinkDeliveryError.failedResourceTypes` is now `failedSinkIds`.
  - A resource-access resolver declares `principalKinds` (default `user` and `team`); the platform never hands it a principal of an undeclared kind and treats it as able to read nothing, so a new principal kind cannot break an older resolver.
  - The wire contract drops `auth-provider` from `contactResolution.type` and gains `custom`.

  Added:

  - `testConnection({ config, logger, signal })` (a no-send check returning `ConnectionTestOutcome`, run first by the setup page's test button), `onConfigChanged({ config, logger })` (called on every pod after a save, through the broadcast hook `notification.strategy.config-changed`) and `dispose()` (called when the plugin is uninstalled).
  - `NotificationDeliveryResult.failure`: `"retryable"`, `"permanent"` or `"recipient-gone"`. `NotificationDigestReason` and `NotificationThreadEvent` are open (a channel must not switch on them without a `default`).
  - Every built-in channel declares its `messageFormat` and capabilities; `scripts/notification-channel-contract.test.ts` checks each one.

- fe5dedc: Freeze the triage contract for 1.0. The contract moves to the new `@checkstack/triage-backend-api` package (every extension point, definition type and contributor helper); `@checkstack/triage-backend` is the plugin only and exports nothing to import.

  Every id a plugin contributes is now qualified `<pluginId>.<id>` and verified against the contributing plugin: issue sources (`healthcheck.issues`), issue kinds (`healthcheck.check`, including the ids in `demotes` / `absorbs`), task kinds, scopes (`navigation.starred`, `catalog.teams`), wall views (`dashboards.dashboard`), timeline providers and coverage gaps (`catalog.no-owner`). A migration rewrites the persisted values (acknowledgement and snooze fingerprints, saved Home scopes, wall-link views); it is idempotent and existing acknowledgements, snoozes, preferences and wall links keep working.

  Also new: a source declares several kinds and an optional `readForSystems`; `subscribe` returns an unsubscribe that triage calls on uninstall; a scope is an open id with a label, summary, empty text, order, aliases and a default flag, and resolves to `{ kind: "systems" | "all" | "unavailable" }`; the system directory is a single-owner extension point; several responder providers merge by priority; timeline buckets are objects (`explains` replaces the literal maintenance win); task kinds declare their label, action, rank and due noun; wall views are open ids and own their scope shape; labels are `Text`; deleted systems arrive through `catalogHooks.systemDeleted`; `triageAcknowledgeExtensionPoint` lets a plugin acknowledge as a user (the on-call plugin no longer uses a host impersonation service).

  BREAKING CHANGES:

  - Import triage extension points, definition types and helpers from `@checkstack/triage-backend-api`; `@checkstack/triage-backend` no longer exports them.
  - `TriageIssueSource.kind` is `kinds` (non-empty tuple); `sourceId`, kind ids, task source ids, timeline `sourceId`, scope ids, wall `view` ids and coverage gap ids must be qualified by your plugin or the plugin fails its boot.
  - `TriageIssueSource.subscribe` returns an unsubscribe function.
  - `homeCoverageGapExtensionPoint.registerCoverageGap` is `triageCoverageGapExtensionPoint.register`; `triageScopeExtensionPoint.provideDirectory` is `triageSystemDirectoryExtensionPoint.register` (single owner); `TriageSystemDirectory.onSystemDeleted` is removed (subscribe to `catalogHooks.systemDeleted`).
  - `TriageScope` is an open string; `TriageScopeProvider.resolveSystemIds` returns a `TriageScopeResolution`; `getIssues` returns `availableScopes` as `{ id, label, order }[]` and a new `scopeInfo`.
  - `TriageResponderProvider.respondersOf` returns `Map<systemId, TriageResponder[]>`.
  - `TriageTimeline.buckets` are `{ status, label?, explains? }` objects.
  - `TriageTaskSource` declares `kinds`; `TriageTask` carries `kindLabel`, `rank`, `actionLabel?`, `dueNoun?`.
  - `WallLinkView` is an open string; `WallLinkScope` accepts a contributed view's own `{ kind, ... }` object; `TriageWallViewProvider.authorizeCreate` receives `environmentId`; the wall-link view slot metadata needs `scopeOf` and `targetIdOf`; `DASHBOARD_WALL_VIEW` is `dashboards.dashboard`.
  - Triage contract snapshots in `api-snapshots/triage.v1.json` were regenerated with `--accept-breaking`.

### Patch Changes

- fe5dedc: Give the integration and script-package contracts their own packages, so a plugin never depends on another plugin's runtime

  `@checkstack/integration-backend-api` holds what an integration provider or an action with a stored connection needs. `@checkstack/script-packages-backend-api` holds `scriptPackageRootRef`, the service that tells a script runner where the installed npm packages are, on a core instance and on a satellite. A plugin loaded by a satellite can now depend on that service; a dependency the satellite does not have fails the load with the service's name instead of handing `undefined` to `init`.

  BREAKING CHANGES:

  - `integrationProviderExtensionPoint`, `connectionStoreRef`, `ConnectionStore`, `IntegrationProvider`, `ConnectionOption`, `GetConnectionOptionsParams`, `ProviderDocumentation`, `TypedProviderConnection`, `parseConnectionConfig` and `ConnectionConfigInvalidError` moved from `@checkstack/integration-backend` to `@checkstack/integration-backend-api`.
  - `TestConnectionResult` is removed: use `ConnectionTestOutcome` from `@checkstack/common`.
  - `defineIntegrationProvider` and the `Erased*` / `Registered*` provider types are no longer exported. Pass the provider to `integrationProviderExtensionPoint.register(...)`.
  - `ResolutionRootStatus` is now `ScriptPackageRoot` in `@checkstack/script-packages-backend-api`. A plugin asks `scriptPackageRootRef` instead of calling `resolveResolutionRoot*`.
  - `EMPTY_MASKING_CONTEXT` and `SecretMaskingContext` are exported by `@checkstack/backend-api` only.
  - The unused `automationRegistriesRef` and `automationArtifactStoreRef` services are removed.

- fe5dedc: Write a local id at every extension point

  Some extension points asked for `nats`, others for `acme-nats.nats`. Now every one of them takes the local id and the platform adds your plugin id. An id that already starts with your own plugin id is taken as it is, so code that wrote the full id still works. The stored ids are the same as before.

  BREAKING CHANGES:

  - An id with a dot must start with your own plugin id. Any other dotted id is refused at registration, with the plugin and the id in the error.
  - The `contributions.ids` setting of `createExtensionPoint` is `"local"`, `"qualified"`, `"legacy"` or `"given"`. `"either"` is removed.

- fe5dedc: Always clean up after a deleted system: its checks, SLOs, dependencies, dashboards, on-call attachments and stream links are removed even when the instance stops right after the delete. Plugins subscribe with the new `onCatalogResourceDeleted`.
- fe5dedc: Answering one on-call alert no longer answers the other alerts of the same system.

  **Acknowledge** on Home answers the alerts of the system that were open at that moment and that you may answer: those sent to you, and all of them when you may respond to on-call alerts of the system. The `triage.system.acknowledged` hook says in `source` whether somebody acknowledged on Home (`home`) or answered an alert (`alert`).

- fe5dedc: On-call alerts reach somebody, and end everywhere, also when something fails on the way.

  - A problem that comes back after it was over, or that is still there when its mute or maintenance ends, alerts the people on call again.
  - When the schedule of a step cannot be read, the next step is alerted instead. Checkstack goes back to the missing step before the alert ends, and keeps trying while nobody else is left.
  - An alert whose first notification failed, and a problem whose alert could not be opened, are found again every minute. One that keeps failing does not hold up the others.
  - With an on-call schedule and no escalation policy, the person on call becomes the responder of a problem also when the schedule could not be read at first.
  - An acknowledge, decline or escalate that arrives while other people are still being notified counts.
  - Raising an alert in GoAlert no longer delays the first notification. An alert that could not be raised or closed there is tried again, is closed where it was raised, and is only called closed when it is. This also covers alerts of a deleted system, and an alert whose raising was given up but that may have arrived there.
  - An acknowledged, resolved or escalated alert and what is told to other tools and automations are stored together, so neither can happen without the other.
  - `notifyUsers` accepts `notificationIds`, for a caller that must know the ids before the messages are sent.

- fe5dedc: Keep on-call schedules correct when the clocks or the people change.

  - Shifts of 8 or 12 hours (any length that divides a day evenly) hand over at the same times of day in summer and winter.
  - Deleting a person no longer changes who is on call now: the running shift stays with the same person, and the others follow in the same order. A deleted team is taken out of escalation policies, also when it was deleted before this version.
  - The team that owns a schedule or policy gets a message when a deleted person or team was part of it, including when a rotation has nobody left or a step alerts nobody.
  - An override counts from the moment it starts, whatever the time zone of the server.
  - After saving a schedule or an escalation policy, the editor treats the saved version as the current one: Discard returns to it, and it no longer asks about unsaved changes.
  - Clearing the time zone of a schedule no longer breaks the editor.

- fe5dedc: Team grants and roles stay consistent. Two changes to one team's role at the
  same time leave one role, an object keeps one owner, a grant for a team that
  does not exist is refused, and `writeRelation`, `removeRelation` and
  `setObjectPublic` no longer accept `*` as an object id. The deletion of a user
  or a team reaches other plugins even if the instance stops right after: a team
  deletion is announced by the new `authGrantHooks.teamDeleted` hook.
- fe5dedc: Freeze the automation extension contract for 1.0.

  New package `@checkstack/automation-backend-api` holds every extension point, `define*` helper, definition type and hook; `@checkstack/automation-backend` is the plugin only (it exports just the template test harness) and re-exports nothing.

  BREAKING CHANGES:

  - Import the automation contract from `@checkstack/automation-backend-api` instead of `@checkstack/automation-backend`. `automationRegistriesRef`, `automationArtifactStoreRef` and the registry types are no longer exported.
  - Trigger callbacks take one object: `contextKey({ payload })`, `evaluateConfig({ payload, config })`, `projectPayload({ payload, config })`, and may be async. Entity trigger specs' `contextKey` follows.
  - The platform no longer ships `automation.numeric_state`. The health-check plugin contributes `healthcheck.numeric_state` (built with the new `defineNumericStateTrigger`); stored automations, runs, waits and dwell timers are rewritten by migration 0020 and GitOps files by a definition upgrade. The former id stays an alias (`TriggerDefinition.aliases`).
  - Template filters are qualified: `FilterDefinition` is `{ id, filter({ value, args }), ... }` and templates write `{{ x | <pluginId>.<id> }}`. The template engine parses dot-qualified and hyphenated filter names after a pipe.
  - `ArtifactTypeDefinition.label` / `description` are `Text`; its `schema` is a `Versioned` (a bare zod schema passed to `defineArtifactType` becomes version 1). Artifact rows record `schema_version` (migration 0020); older rows are migrated when consumed.
  - `TriggerDefinition.payloadSchema` accepts a `Versioned`; runs and dwell timers record the payload version (migration 0021) and old dwell snapshots are migrated before they fire. `defineEntityType` takes `stateVersion`, recorded on `entity_transitions`.
  - `ActionResult.error` is `string | { message, code?, retryable? }`; new `externalUrl`, `artifacts` (with `producedArtifact`) and `ActionDefinition.alsoProduces`, `effect`, `timeoutMs`, `idempotent`, `aliases`.
  - `TargetDimension` is an open id: the four built-ins keep their short ids, any other dimension is qualified by its plugin and its ids live under `target.extra`. `TARGET_DIMENSIONS` is now the built-in list; use `selectionIds` / `selectionDimensions`.
  - `EntityRefKind` is any qualified kind; the run subject kinds are declared as `RUN_SUBJECT_KINDS`. `OutcomeAnchor.subjects`, `OutcomeSpec.aliases` / `docsUrl` / `since`, `keywords` are `Text`.
  - An entity kind must name its owning plugin (`incident`, `catalog-system`, `<plugin>.<noun>`).
  - Hook `automation.run.announced` is now `automation.run.changed` (old id drained through `legacyIds`). `Hook` gained `version`, `description`, `legacyIds`.

- fe5dedc: Migrate to the typed-object foundation helpers (`emitHook`, `onHook`, `eventBus`, `signalService`, `notFound`, `withScopedTransaction`, `rpcClientAs`, `withConfigMeta`, worker `enqueue`/`handler`) and the bound `coreServices.eventBus`; integration frontends no longer read `hasConnectionSchema`.
- fe5dedc: Secrets, tokens and URLs are "replaced" everywhere; "rotate" is gone from messages and API descriptions. A refusal to use a secret names the permission as it is called on the role page and says who can help. `@checkstack/secrets-common` exports `SECRET_USE_PERMISSION_NAME` and `secretUseHint` for that text.
- fe5dedc: Messages, lists, exports, automation templates and assistant answers no longer show a record's id when its name cannot be read; they say "Unknown system" (user, team, stream and so on) instead.
- fe5dedc: Messages no longer show a record's id. Errors, dry-run summaries and confirm cards say the record's name where it is at hand, and else say it without the id ("This system no longer exists."). The id stays in the error's `data` or `cause` and in log lines.

  - `notFound({ what, id })` now reads "This <what> no longer exists." and carries `data: { id }`.
  - A dependency that would close a circle reports the systems as `data.systemIds` (`DependencyCycleErrorDataSchema`) instead of inside the message.
  - A maintenance window that an automation creates without a title is named after its system.
  - New: `noLongerExistsText({ thing })` in `@checkstack/common`.

- fe5dedc: The alert list filters by the systems you can read before it limits the number of rows, so it no longer shows fewer alerts than exist.
- fe5dedc: On-call page notifications no longer claim "Nobody has acknowledged this yet": the body is written once at send time and stayed wrong in the inbox after the page was acknowledged. A guard test keeps state claims out of on-call notification bodies.
- fe5dedc: Alerting from a problem or incident now checks that the sender can read it and that it belongs to the alerted system.
- fe5dedc: Fix three on-call and voice UI wording bugs. The escalation policy editor now shows the name of every saved person target (`getPolicy` returns a `people` list resolved in one lookup; a deleted user shows "Unknown person", schedules and teams never fall back to a raw id). The page timeline words acknowledgements like the pages list ("acknowledged on a phone call") instead of printing the raw source. The speech library badge for engines that run on your servers now reads "Runs on your servers" so it no longer contradicts the "Not installed" status.
- fe5dedc: No alert is opened or escalated for a problem that has already resolved.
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

- fe5dedc: Plain-language pass over automation, integrations, notifications, the assistant, on-call and voice, from the pre-release visual QA.

  - Phone providers (SIP, Twilio) and the OpenAI-compatible connection are grouped into sections with plain labels and help; protocol fields sit under "Advanced". Settings validation messages are plain sentences.
  - Notification channel setup shows the real Acknowledge button address with a Copy button instead of a plugin-id placeholder. Failed sends use one shared wording (`egressErrorText`), so a DNS or connection failure never reaches a person as `getaddrinfo ENOTFOUND`.
  - Email: the SMTP username is a plain field instead of a masked secret. A data migration (version 3) decrypts the stored username; nothing is lost. `@checkstack/backend-api` exports `withDecryptedField` for such migrations.
  - Automation run detail: readable timestamps, no `trigger.payload` or step-id jargon, a breadcrumb that names the automation. Editor summaries read as sentences.
  - On-call: unified timeline order and time format, readable time zones, clearer escalation labels, the page notification says "View on-call page" and never falls back to a raw system id.
  - Voice: call script preview describes steps in words, "step" replaces "node", settings sections are reachable through tabs.
  - Assistant: labeled change mode, a "Connect an AI provider" action when no connection exists, "Assistant skills" title.
  - American English throughout ("canceled", "organization", "behavior").

- fe5dedc: Prepare the listeners and workers for a queue that retries and delivers to every pod.

  - An event that is delivered twice starts an automation once, and counts once in a trigger window.
  - Cron and interval triggers follow their automation as soon as it is saved, enabled, disabled or deleted, without a restart. A tick starts only the automation it belongs to (it started every enabled automation with the same kind of time trigger), and a pod that shuts down no longer cancels the schedules of the others. Existing schedules are kept.
  - One automation with an invalid time trigger no longer keeps the platform from starting.
  - A check result is evaluated for anomalies by one pod instead of all of them.
  - On-call: a failed problem lookup no longer drops the page, and a page whose pod died before anyone was notified is notified when the event is delivered again.
  - On-call: two people who press "escalate" at the same moment move the page on once. Before, both presses could count when the clocks of two pods differed.

  BREAKING CHANGES:

  - `onEntityChanged` requires `delivery`, and a work-queue handler that throws is retried. Name the mode, and make the handler idempotent.
  - The teardown a trigger's `setup` returns gets `{ reason }`. Leave shared state alone when it is `"shutdown"`, and release it when it is `"removed"`.
  - A trigger's `setup` runs again when its automation changes, and `fire` starts a run of that automation only. Make `setup` idempotent.

- fe5dedc: After a restart or an upgrade, the timers of open pages are armed again from the database at start-up. A timer that the restart took with it, which the in-memory queue always does, now escalates when it is due instead of up to 90 seconds later.

  The same applies to alerts that are still to be raised or closed in another tool (hand-off).

- fe5dedc: An upgrade finishes on its own when the database stalls for a moment while the new version starts. Converting stored automations, moving secrets into the secret store, turning subscriptions into follows and similar one-time steps were given up on the first error and only tried again at the next restart. They are now repeated in the background until they succeed.

  - New `runUpgradeStep` in `@checkstack/backend-api` for plugins that upgrade data in `afterPluginsReady`.
  - Copying team access to telemetry sources no longer skips a source for good when it failed once.
  - Encrypting secrets that an older release stored in the clear (GitOps providers, telemetry sources, connection backups, channel, storage and voice settings) is one of these steps. `healStoredConfigs` now throws at the end when a config could not be read for another reason than its content.
  - Deciding which data an installed plugin continues with (after a rename, or when a built-in plugin has its id) is tried again for up to 21 seconds before the plugin's migrations run. When it keeps failing, the plugin does not start and its data is untouched.
  - An installed plugin written for 0.x that fails to start is part of the notice administrators see after the upgrade, also when it declares no supported release. `registerHttpHandler(handler, path)` from 0.x is refused with the new form instead of failing every request.
  - A plugin whose id a built-in plugin took over keeps its configs as well as its tables, and gets both back with a version that has an id of its own.
  - Errors of the config store and the old API are recognized across two copies of `@checkstack/backend-api`, as they appear when an installed plugin brings its own.

- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- fe5dedc: Clearer texts when you set up a channel or a connection, and in alerts.

  - Setup guides name the field to fill in instead of "the field above", and start with the first step.
  - The help of a field says something its label does not. Azure AD is now called Microsoft Entra ID.
  - An escalated on-call alert keeps its title and adds "(escalated)". A satellite that returns is announced as "Satellite EU West is back online", without its region code.

- fe5dedc: Auth 1.0 contract freeze: a sign-in method is a registry definition, and a new OAuth or OIDC provider needs no core edit.

  - New `@checkstack/auth-backend-api` holds everything a strategy plugin imports: `AuthStrategy`, `authStrategyExtensionPoint`, `linkCodeChannelExtensionPoint` and its provider types, `runStrategyTest`, `oauthCallbackUrl`, and the helpers `linkPendingResponse`, `redirectToAuthError`, `resolveClientIp`, `trustedProxyHopsFromEnv`. Strategy plugins and notification-backend and triage-backend depend on it instead of `@checkstack/auth-backend`.
  - `AuthStrategy` extends `RegistryDefinition`: `label`, `description`, `icon`, `order`, `category`, `docsUrl`, `keywords`, `deprecated` and a versioned `config`. Behaviour is declared, never decided by id: `kind` (`local-credential`, `oauth`, `external`), `defaultEnabled`, `requiresManualRegistration`, `supportsLinkIntent`. The platform has no `=== "credential"` branch left; `scripts/auth-strategy-contract.test.ts` guards it.
  - Generic OAuth/OIDC: `oauth: { protocol: "generic", describe({ config }) }` describes any provider and the platform wires better-auth's generic OAuth plugin for it (sign-in, callback and Connect included).
  - The client flow and its form fields are declared once in `@checkstack/auth-common` (`AuthClientFlow`, `AuthFormField`, labels are `Text`), served unchanged, and open: a field `type` is a string, a `custom` flow is rendered by a `SignInMethodSlot` filler of the strategy's frontend plugin, and the login page shows a flow it does not know as unavailable.
  - `setup({ baseUrl })` replaces `setupUrls` (async, returns `{ urls, instructions? }`); new `onConfigChanged` and `dispose`; the strategy registry is an owned registry (a duplicate id throws naming both plugins, an uninstalled plugin's strategy leaves and is disposed). A new strategy id must be qualified `<pluginId>.<id>`; the persisted built-in ids `credential`, `github`, `ldap` and `saml` are unchanged and reserved for their own plugins, so stored configs, accounts and identity-provider callback URLs keep working. Stored configs are read through the strategy's `Versioned` config (the AI dry run now serves `configOf`).
  - `upsertExternalUser` refuses a `providerId` the calling plugin did not register as an external strategy; `getOwnStrategyConfig` resolves the caller's strategy from the registry (new optional `strategyId`) instead of guessing it from the plugin id.
  - Link-code delivery: providers have an `id`, channels declare `requiresVerifiedEmail` (the platform no longer special-cases `kind: "email"`), `kind` is an open string, failures are `{ ok: false, code, message? }`, message text is `Text`.
  - `ResourceResolver.search` returns `{ items, total? }` (every resolver updated) and `auth.searchResources` serves `subtitle`, `icon`, `url`, `archived` and `total`; `ResourceResolver.readAccessRuleId` is `readAccess` (the `AccessRule`).
  - Better-auth's password account provider id is the constant `PASSWORD_ACCOUNT_PROVIDER_ID` with `isPasswordAccountProvider` in `@checkstack/auth-common`; the platform no longer compares account provider ids to a literal.
  - Settings search keywords for the sign-in pages are derived from the registered strategies; the static page definitions name no vendor.
  - `AuthenticationStrategy` is `RequestAuthenticator` and `hostServices.authenticationStrategy` is the typed `hostServices.requestAuthenticator`.

  BREAKING CHANGES:

  - `@checkstack/auth-backend` no longer exports `authStrategyExtensionPoint`, `AuthStrategyExtensionPoint`, `linkCodeChannelExtensionPoint`, the link-code types, `linkPendingResponse`, `redirectToAuthError`, `buildAuthErrorUrl`, `encodeAuthError`, `resolveClientIp`, `trustedProxyHopsFromEnv`, `parseTrustedProxyHops`, `TRUSTED_PROXY_HOPS_ENV` or `authHooks`. Import them from `@checkstack/auth-backend-api` (`authAuditHooks.personalAccessTokenChanged` moved to `@checkstack/auth-common`; `auth.config.reload-requested` is internal). `redirectToAuthError`, `buildAuthErrorUrl` and `encodeAuthError` take one object argument.
  - `AuthStrategy`, `AuthStrategySetupUrl`, `AuthStrategyRegistry`, `AuthStrategyMigrationChain` and `AuthClientFlow` left `@checkstack/backend-api`. `displayName` is `label`; `configVersion`, `configSchema` and `migrations` are `config: Versioned`; `requiresManualRegistration` is optional (default by `kind`); `kind` is required; the `credential` client flow is removed (a password method is `kind: "local-credential"`); `setupUrls` is `setup`; `adminInstructions` and labels are `Text`.
  - `auth.getStrategies` and `auth.getEnabledStrategies` serve the shared registry fields: `displayName` is `label`, and every entry has `kind`. The client flow `oauth` carries no `credential` variant; form fields gained `description`, `autocomplete`, `required` and an open `type`. `auth.getOwnStrategyConfig` takes an optional input. `LinkCodeChannel.kind` is an open string.
  - `LinkCodeChannelProvider` requires an `id`; `LinkCodeDeliveryResult` failures are `{ ok: false, code, message? }`; a channel that must be backed by the verified email declares `requiresVerifiedEmail`.
  - A third-party strategy id must be `<pluginId>.<id>`; `upsertExternalUser` fails with `FORBIDDEN` for a provider the caller did not register. With no `local-credential` strategy installed, password sign-in is off (it used to default to on).
  - `ResourceResolver.search` resolves `{ items, total? }` instead of an array; `ResourceResolver.readAccessRuleId` is `readAccess: AccessRule`. `AuthenticationStrategy` and `hostServices.authenticationStrategy` are renamed `RequestAuthenticator` and `hostServices.requestAuthenticator`.
  - `auth.searchResources` and `auth.searchShareableResources` output items carry optional `subtitle`, `icon`, `url`, `archived` and the response an optional `total` (additive on the wire; accepted with `--accept-breaking` for the renamed strategy DTO fields).

  Stored data is unchanged: strategy ids, config rows, `account.providerId` and identity-provider callback URLs are the same, so no migration is needed.

- fe5dedc: Extensibility 1.0, dashboards / command / usage-reporting / tips contracts.

  BREAKING CHANGES:

  - Contracts moved out of the implementation packages. `searchProviderExtensionPoint`, `CommandDefinition`, `createFilterAccessibleIds` and `FilterAccessibleIds` now come from `@checkstack/command-backend-api`; `usageMetricsExtensionPoint` and its definition types from `@checkstack/usage-reporting-backend-api`; `tourChapterExtensionPoint` from `@checkstack/tips-backend-api`. The old exports of `@checkstack/command-backend`, `@checkstack/usage-reporting-backend` and `@checkstack/tips-backend` are removed (no re-exports); depend on the `-api` package.
  - Command palette: `register({ provider })` is now `register({ providers: [...] })` (a plugin may contribute several; a duplicate id throws naming both plugins). A provider's `search(query, context)` is now `search({ query, context })` with `context = { principal, locale, limit, signal, userAccessRules, filterAccessibleIds }`; results gain `score`. `BackendSearchProvider` is now `SearchProviderDefinition`. Titles, subtitles, categories and the provider `name` are `Text`; `COMMAND_CATEGORY` is a `Text` message ref exported from `@checkstack/command-common`. Result `requiredAccessRules` are `AccessRule` objects and are served unchanged (no plugin prefix is added), so a plugin may require another plugin's rule. A dotted result id must start with the contributing plugin id (or a declared `aliasNamespaces` entry). The provider registry is instance-owned instead of module-global.
  - Usage reporting: every metric declares `label` and `description` (`Text`), optional `unit` and `level` (`size` defaults to `basic`; gauges and counters are `usage`), and gauges/counters accept a `labels` allow-list (list or pattern). `size` uses `name` instead of `key`. `collect` takes `{ signal }`. `getStatus` returns `contributedMetrics`, shown under the report preview.
  - Tips: `TourContribution` is branded and can only be built with `defineTourContribution`. `defineTourChapter` accepts `after` / `before` anchors; ordering is done by `orderChapters` on the backend and in the browser.
  - Dashboards: `dashboardBlockExtensionPoint.register` takes an explicit `kind: "dataSource" | "widget"` (no property sniffing) and an optional `aliasNamespaces`. `defineDashboardWidgetSpec` qualifies widget ids; ids are verified against the registering plugin. Stored panel queries and visualization options are versioned: `queryVersion` / `queryMigrations` on `defineDashboardDataSourceSpec`, `optionsVersion` / `optionsMigrations` on visualization specs; the version lives in a reserved `$v` key and an unstamped stored document is version 1 (no data migration needed, existing dashboards keep working). The starter templates no longer name `healthcheck.*` / `slo.*` data sources: plugins contribute template panels through `DashboardTemplatePanelsSlot`; the AI building-blocks example panel is built from the first registered time-series data source.

- fe5dedc: The problem lifecycle moment "it is over" is now called `resolved` everywhere, matching the incident wording. The hook is `problems.problem.resolved` (the old id `problems.problem.closed` stays a `legacyIds` entry and the delivery queue stays pinned to it, so queued deliveries drain); `problems.problem.flapping` is announced as `problems.problem.flapped` the same way. The automation trigger is `automation.problem_resolved` ("Problem resolved"); `problem_closed` stays an alias, and migration 0022 of `@checkstack/automation-backend` rewrites every stored reference (saved automations, runs, wait locks, dwell timers, window events, run state), so saved automations keep working without any action. The timeline event and the problem state stay `closed`.

  BREAKING CHANGES:

  - `problemHooks.closed` and `ProblemTriggerEvent` `"closed"` are now `problemHooks.resolved` and `"resolved"` (`@checkstack/problems-common`); `trigger.payload.event` is `"resolved"` for that moment.
  - `automationPrimitiveIds.problemClosed` is `automationPrimitiveIds.problemResolved` (`automation.problem_resolved`).

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/triage-common@1.0.0
  - @checkstack/catalog-common@3.0.0
  - @checkstack/incident-common@2.0.0
  - @checkstack/auth-common@1.0.0
  - @checkstack/secrets-common@1.0.0
  - @checkstack/automation-common@1.0.0
  - @checkstack/notification-common@2.0.0
  - @checkstack/oncall-common@1.0.0
  - @checkstack/integration-backend-api@1.0.0
  - @checkstack/notification-backend-api@1.0.0
  - @checkstack/problems-common@1.0.0
  - @checkstack/automation-backend-api@1.0.0
  - @checkstack/voice-backend-api@1.0.0
  - @checkstack/catalog-backend-api@1.0.0
  - @checkstack/command-backend-api@1.0.0
  - @checkstack/oncall-backend-api@1.0.0
  - @checkstack/tips-backend-api@1.0.0
  - @checkstack/triage-backend-api@1.0.0
  - @checkstack/cache-utils@1.0.0
