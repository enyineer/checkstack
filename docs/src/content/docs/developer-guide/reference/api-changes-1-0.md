---
title: "API changes in 1.0"
description: "Every procedure, input, output and permission that changed between Checkstack 0.x and 1.0, by plugin, for people who maintain an API client."
---

Checkstack 1.0 versioned its API and cleaned up names and shapes. You do not have to change an existing client: the paths a 0.x client uses keep answering the way 0.x did. This page lists what the versioned API does differently, for when you move a client to it.

## What an old client gets

A 0.x client calls `/api/<plugin>/<procedure>` or `/rest/<plugin>/<procedure>`. Those unversioned paths still find a renamed procedure, understand a renamed input field and return the fields 0.x returned:

```bash
# Written for 0.x, still works
curl -H "Authorization: Bearer $TOKEN" "$BASE_URL/rest/catalog/getSystems"

# The 1.0 API
curl -H "Authorization: Bearer $TOKEN" "$BASE_URL/rest/catalog/v1/listSystems"
```

A few procedures have no counterpart because their feature is gone. They answer `410 Gone` with a message that names what to use instead. Everything else in the response stays as it was.

> [!NOTE]
> The versioned paths (`/api/<plugin>/v1/...`) never translate anything. Use them for new clients. The generated SDK and every current tool already do.

New limits apply to both: ids are 1 to 255 characters, and names, descriptions and lists have a maximum. A value above a limit is answered with `BAD_REQUEST` and the field path.

AI tools are named after procedures, so a renamed procedure renamed its tool (`catalog.getSystemContacts` is `catalog.listSystemContacts`). An MCP client reads the current names when it connects. If you keep an allow-list of tool names in your own client, update it there.

## Changes by plugin

Each entry says what the versioned API does now.

### ai

- **Access** `ai.skill-create.manage` is removed; use `ai.skill.manage` (create, edit and delete skills). `ai.chat.read`, `ai.skill.read` and `ai.memory.read` are now granted to signed-in users by default, so every Viewer can chat; the assistant can only use tools the person's own access allows.
- **API** `listConversations` takes an optional `{ limit }` (default 100, maximum 200) and is bounded.
- **API** The `system_issues` AI tool keeps its name but is the projection of `triage.getIssues`: it returns `groups` per system with `issues`, plus `checkedSources`, `inaccessibleSources` and `failedSources`.

### anomaly

- **Access** Suppressing, unsuppressing and muting need the new `anomaly.anomaly_feed.operate` rule and read access to the system (manage on the system is no longer required). Muting your own notifications is personal and needs only sign-in. `getAnomalyConfig` and `getAnomalyAssignmentConfig` need health check configuration read (`healthcheck.healthcheck.read`).
- **Access** Team roles now reach anomalies through their system: a team Responder on a system can suppress and unsuppress its anomalies, a Viewer can only read them. Editing detection settings follows the health check, so it needs the Editor role on every system the check is assigned to. Anomalies and triage issues of a private system are hidden from callers without a team role on it.
- **Access** Anomaly alerts reach only people who hold the anomaly read rule (`anomaly.anomaly_feed.read`, capability "View anomalies") on top of read access to the system, for a follow, a default follower and a team channel alike (a team channel needs a current manager of the team holding it). Followers of a system who lack the rule stop getting anomaly messages; add "View anomalies" to their roles if they should.
- **API** `listAnomaliesPage`: input fields `from` / `to` are renamed `startDate` / `endDate`; `states` accepts at most 10 entries and `cursor` at most 500 characters. `getAnomalies.limit` is an integer 1 to 500 (default 50).

### announcement

- **API** `dismissAnnouncement` takes `{ id }` instead of `{ announcementId }`. Titles are limited to 200 and messages to 5000 characters.

### auth

- **API** `getRegistrationSchema` is removed (the form renders from the settings schema). `getRegistrationSettings` is the get procedure of `platform.registration`, `setRegistrationStatus` keeps its name and input and now returns the saved settings `{ allowRegistration }` instead of `{ success }`. `setMcpOAuthSettings` returns the saved settings. A `defineSettings`-served read returns the stored value with defaults filled in.
- **Access** `auth.users.create.manage` is removed; use `auth.users.manage`. `auth.roles.create.manage`, `auth.roles.update.manage` and `auth.roles.delete.manage` are removed; use `auth.roles.manage` (create, update and delete roles). Roles that held only one of the split rules now hold the merged rule. Assigning roles to a user needs `auth.users.manage`. The OAuth scope `checkstack:write` also expands to every `*.operate` rule.
- **API** New `getCapabilities` (the capability catalog grouped by feature, with presets and guest presets; apply a guest preset with its `capabilityIds` and its `extraRules`), `previewRoleChange` (dry run of a role change: every validation issue, capabilities gained and lost, affected users) and `getReplacedRoles` (service use). `createCustomRole` and `updateCustomRole` take `basePreset`, `addedCapabilities`, `removedCapabilities` and `extraRules`. `getRoles` now returns `kind` (`preset`, `custom` or `anonymous`), `basePreset`, `capabilities` (`added`, `removed`, `effective`) and `extraRules` next to the existing fields. The deprecated flat-list `createRole` and `updateRole` procedures are removed (also from the SDK and the AI tools); use `createCustomRole` and `updateCustomRole`. New AI tool `auth.proposeRole` and the "Designing roles" guidance.
- **API** New `myAccessibleTypes` (`{ action?: "read" | "operate" | "manage", objectGrantsOnly?: boolean }`) lists the types the caller holds team grants on at a level; `myManageableTypes` is unchanged.
- **API** New `explainAccess` (`{ principal, target }`): why a user, application, guest, role or team can or cannot do something, with the sources, the blockers and the cheapest fix. Additive. A user may explain themselves; explaining others needs `auth.roles.read` plus `auth.users.read` or `auth.teams.read`.
- **API** Team roles gain `responder`: `writeRelation` takes `viewer`, `responder`, `editor` or `owner`, and the relation outputs of `listObjectRelations`, `listObjectRelationsBulk` and `listSubjectRelations` can return `responder`. The action inputs of `check`, `listAccessibleObjectIds`, `listMyAccessibleResources` and `hasAnyTypeGrant` accept `operate` (and `check` accepts `share`). `canCreate` takes an optional `parentAction`, `listObjectsForTeams` an optional `inheritedAction`. All additive.
- **API** `accessRules` is renamed `getMyAccessRules` (`/api/auth/v1/getMyAccessRules`).
- **API** `deleteUser`, `deleteRole`, `deleteApplication`, `regenerateApplicationSecret` and `deleteTeam` take `{ id }` instead of a bare string.
- **API** The session and token inputs (`revokeMySession`, `revokePersonalAccessToken`, `listUserSessions`, `revokeUserSession`, `revokeAllUserSessions`, `deleteOAuthClient`) bound `id`, `userId` and `clientId` to 1 to 255 characters.
- **API** `getEnabledStrategies` no longer returns the legacy `type` field; use `clientFlow`. It now returns `supportsConnect`.
- **API** `upsertExternalUser` (service) drops `linkExistingAccountsByEmail` and never links by email. Its output is now a union on `outcome`: `signed-in` (`userId`, `created`, `linked`) or `link-pending` (`linkFlowToken`) for a pending link request; a denied request fails with `FORBIDDEN`. New optional inputs `linkIntent` and `emailIsPlaceholder`. New anonymous procedures `getPendingLinkByCode`, `sendLinkCode` and `confirmLinkCode` and user procedures `getMyLinkRequest` and `reportLinkRequestNotMe` serve the approve-with-a-code flow; the new table `auth_account_link_flows` holds its browser flows (hashed tokens, 30 minutes). Auth strategies set `supportsLinkIntent` to support Connect (see [Custom auth plugins](/checkstack/developer-guide/security/custom-auth-plugins/#supporting-connect)).
- **API** New `listMySignInMethods`, `createLinkIntent`, `markEmailVerified`, `listAccountLinkRequests`, `decideAccountLinkRequests` and `getIdentityAuditLog`. `getUsers` returns `emailVerified` and `invitedPending`; `getCurrentUserProfile` returns `emailVerified` and `emailIsPlaceholder`. `updateStrategy` fails with `PRECONDITION_FAILED` when disabling a strategy would lock every administrator out.
- **API** Stricter input bounds: ids 1 to 255 characters (`ResourceIdSchema`), names 100, descriptions 500, passwords 1024, and relation and access-rule arrays are capped.
- **API** Strategy configs are bounded (a value saved before the upgrade may stay above a limit). LDAP: `url` 2048; `bindDN`, `baseDN`, `searchFilter` 1024; `bindPassword` 4096; attribute names (`usernameAttribute`, `attributeMapping.*`, `groupMapping.memberOfAttribute`) 128; `groupMapping.mappings` at most 500 entries with a non-empty `directoryGroup` (1024) and `checkstackRole` (128); `tlsOptions.ca` 65536; `timeout` an integer 100 to 120000 ms. SAML: `idpMetadataUrl` and `idpSingleSignOnUrl` 2048; `idpMetadata` 1048576; `idpEntityId` 1024; `spEntityId` non-empty (1024); certificate and key fields 65536; attribute mappings and `groupMapping.groupAttribute` 512; `groupMapping.mappings` at most 500 entries with a non-empty group and role. GitHub: `clientId` 512, `clientSecret` 1024.

### automation

- **Access** New `automation.automation.operate` rule: `manualRun` (Run now) and `cancelRun` no longer need manage. Per-automation run history opens with a team grant on the automation. `listRuns` returns only runs of automations the caller may read, with or without `automationId`; an automation the caller may not read gives an empty list. `testStep` needs manage, and its `dryRun` and `execute` modes also need the right to choose the service account and to use the step's secrets.
- **Access** The built-in steps for incidents, maintenances, health checks, dependencies, systems and problems check what the automation's service account may change. An event starts a run only when the account may read what it is about, and the Jira issue triggers need `integration-jira.search_issues.read`. Give the service account the missing permission or a team role; the failed step or **Check an event** names it.
- **Data** The `trigger.eventId` scope alias is removed; use `trigger.event`. Stored automations, waiting runs and in-flight run scopes are rewritten on upgrade. An automation declared in Git that still uses the alias is rewritten to `trigger.event` on every sync and its provenance shows a warning until you change `trigger.eventId` to `trigger.event` in your repository. The editor, the API (`validateDefinition`, create, update) and the AI `automation.propose` dry run reject the alias with the field path and the fix.

### cache and queue

- **API** cache `listEntries`: default limit 50, maximum 200. queue `listJobs`: default limit 50.
- **API** Queue and cache provider configs are bounded. `queue-bullmq`: `host` non-empty and at most 253, `port` and `concurrency` integers, `db` an integer 0 to 255, `keyPrefix` 128, `password` 4096. `queue-memory`: `concurrency` an integer, `maxQueueSize` an integer up to 10000000, `heartbeatIntervalMs` an integer up to 3600000; its display name is now "In-memory queue". `cache-memory`: `maxEntries` an integer 1 to 10000000, `sweepIntervalMs` an integer up to 3600000; display name "In-memory cache". `cache-redis`: `host` 253, `db` an integer 0 to 255, and `password` is now a secret field (redacted on read; an existing plaintext value keeps loading) up to 4096.

### catalog

- **API** Renamed procedures (same input and output unless noted): `getSystems` to `listSystems`, `getGroups` to `listGroups`, `getSystemContacts` to `listSystemContacts`, `getSystemLinks` to `listSystemLinks`, `getSystemGroups` to `listSystemGroups`, `getSystemEnvironments` to `listSystemEnvironments`. Example: `/api/catalog/getSystems` is now `/api/catalog/listSystems`. The AI tools `catalog.getSystemContacts`, `getSystemLinks`, `getSystemGroups` and `getSystemEnvironments` are renamed the same way.
- **API** Inputs are bounded: ids 1 to 255 characters; `description` on `createSystem`, `updateSystem` and `createEnvironment` at most 10000; `teamId` at most 200; `addSystemContact.label` at most 120 and `email` at most 320; `reorderGroups.orderedIds` at most 1000; `setSystemEnvironments.environmentIds` and `resolveEnvironments.environmentIds` at most 500.
- **API** The `Environment` output has a required `isDefault: boolean`; hand-built `Environment` objects (fixtures, mocks) must set it. `setDefaultEnvironment` is new.
- **API** Saved catalog views are removed: the `getViews` / `listViews` and `createView` procedures, their AI tools, the `catalog.view.read` / `catalog.view.manage` rules, the "Save views" capability and the `views` table (dropped by a migration). No screen used them. The service-only `getSystemGroupIds` procedure is removed too; read a system's groups with `listSystemGroups`.

### command

- **API** `search.query` is limited to 200 characters. `command.search` results can have `type: "setting"`; code that switches exhaustively over the result type must handle it.

### dashboards

- **Access** System dashboards follow their system. A team role on the system reads its dashboards, and a dashboard of a private system is hidden from callers without a team role on it. Holding the global system read permission is no longer required to see a system dashboard (the dashboard permissions decide), and an owning team is optional when you create one.
- **Behavior** Home has no Dashboard view and no built-in home dashboard anymore. Users pin any number of dashboards below the triage list; Home shows none by default. Your saved home dashboard becomes your first pin, and the organization-wide home dashboard becomes the first default pin for everyone without their own.
- **API** `getHomeDashboard`, `setMyHomeDashboard`, `resetMyHomeDashboard` and `setGlobalHomeDashboard` are removed. Use `getHomePins`, `setMyHomePins` (the complete ordered list), `resetMyHomePins` and `setGlobalHomePins`.
- **Access** The default pins for everyone need the new `dashboards.home.manage` rule instead of `dashboards.dashboard.manage`. Pinning your own needs only sign-in. `listDashboards` and `getDashboard` answer team-grant-only callers. New `getPublicAccessGaps` and a warning in the editor when a public dashboard has a data source guests cannot use.
- **API** Dashboard, system and team ids in inputs are limited to 255 characters.

### dependency

- **Access** Dependencies follow both of their systems. Reading needs a role on either system; creating, editing or deleting an edge needs the Editor role on BOTH systems (or the global manage rule). Before, only the source system was checked. The edge editor and the dependency map only offer systems you can change, and an edge you cannot change on both ends is read-only. An edge whose systems are all private is hidden from callers without a team role.
- **Access** `listDependencies` is public: the dependency map is part of "View dependencies" and works for guests whose Anonymous role holds it. `dependency.map.read` is deprecated and no longer enforced; use `dependency.dependency.read`.
- **API** Renamed procedures: `getDependencies` to `listSystemDependencies` (input `{ systemId, direction }` unchanged), `getAllDependencies` to `listDependencies` (AI tool `dependency.list` unchanged), `getWarnings` to `getBulkWarnings` (`systemIds` at most 500).
- **API** Inputs are bounded: ids 1 to 255 characters, `label` at most 500, `healthCheckRules` at most 100 cells, `saveNodePositions.positions` at most 5000 with finite `x` and `y`.

### gitops

- **Access** New `gitops.provider.operate` rule: "Trigger sync" no longer needs manage.
- **API** The deprecated secret proxies `listSecrets`, `createSecret`, `rotateSecret`, `deleteSecret` and `getSecretUsage` and the `gitops.secret.read` / `gitops.secret.manage` access rules are removed; use the `secrets` plugin. A migration copies existing role grants to `secrets.secret.read` / `secrets.secret.manage`. Rotating or changing a secret still re-syncs referencing entities.
- **API** `listProvenance` is paginated (`limit` 1 to 100, default 20, and `offset`), returns `{ items, total, limit, offset }` instead of an array, gained a `kind` filter, and its input is no longer optional. The new `listSyncedProvenance` (not exposed to AI) returns the synced entries for editor lock indicators, capped at 5000 with a `truncated` flag.
- **API** Provider and provenance strings are bounded: target 500, path pattern 1000, base URL a URL of at most 2000, token 4096, sync interval 60 to 86400 seconds.

### healthcheck

- **API** `setPlatformNotificationDefaults` returns the saved defaults instead of nothing; the input and `getPlatformNotificationDefaults` are unchanged.
- **Access** New `healthcheck.healthcheck.operate` rule: pause, resume and run now no longer need manage or manage on the system. Opening a check's configuration needs configuration read, which is an operate-level capability (Viewers see status only). `getSystemAssociations` and `getBulkAssignedHealthCheckCounts` need only the health status rule.
- **Access** Health checks follow their systems. A team's role on a system covers the checks assigned to it: Viewer reads the check and its assignments, Responder pauses, resumes and runs it, Editor changes it. A check assigned to several systems needs the role on every one of them for changes, and any one for reading. A check assigned only to private systems is hidden from callers without a team role. The assignment list shows a Viewer only the rows of systems they can read.
- **API** Input field `configId` is renamed `configurationId` on `getConfigurationAssignments`, `resolveEnqueueEnvironments` and `disassociateSystem`.
- **API** `getBulkSystemHeartbeat`: input fields `from` / `to` are renamed `startDate` / `endDate`.
- **API** `getHistory` and `getDetailedHistory` require `limit` to be an integer 1 to 100 (default 10) and `offset` an integer 0 or more; `getRunsForAnalysis.limitPerAssignment` must be an integer 1 to 1000; `maxBuckets` and `targetPoints` must be integers; the bulk reads (`getBulkAssignedHealthCheckCounts`, `getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHealthMatrix`, `getBulkHealthState`) accept at most 1000 system ids (`MAX_BULK_SYSTEM_IDS`).
- **API** Create and update configuration bound `name` (200), `strategyId` (200), `collectors` (50), per-collector `assertions` (100), `satelliteIds` (100) and `environmentIds` (200). The bulk reads (`getBulkAssignedHealthCheckCounts`, `getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHealthMatrix`, `getBulkHealthState`) accept at most 1000 `systemIds` (`MAX_BULK_SYSTEM_IDS`).
- **API** Strategy and collector configs of every `healthcheck-*-backend` plugin, `collector-hardware-backend` and the log, metric and trace stream strategies are bounded (a stored value, or an unchanged value of a GitOps manifest, may stay above a limit): hostnames 253, URLs 2048, identifiers (user, database, service, container, job, node) 255, credentials 1024, PEM material 65536, paths and OIDs 1024, commands and queries 10000, scripts and request bodies 100000, header names 256 and values 8192, list and record entries 100, timeouts an integer 100 to 600000 ms, Redis database 0 to 255, TLS `minDaysUntilExpiry` 0 to 3650, collector windows at most 86400 s. Secret and templatable markers are unchanged.
- **API** `createConfiguration`, `updateConfiguration` and `createAndAssign` reject a duplicate with `CONFLICT` when the collector reports one (currently one alert per log pattern: same stream and pattern).
- **API** Removed procedures `getAssignmentsForSatellite` and `ingestSatelliteResult` (the satellite bridge replaces them).
- **API** AI tools renamed: `healthcheck.notifySystemSubscribers` is `healthcheck.notifySystemFollowers`, and `healthcheck.notifySystemGroupSubscribers` is `healthcheck.notifySystemGroupFollowers`. The group variant reaches people who follow the group itself or everything, not people who follow only one system of the group.
- **Behavior** Rules (assertions) use model v2. Stored rule lists migrate automatically on upgrade: each rule gets a stable id, `severity: unhealthy`, `optional: false` and an explicit `expectedType`, and the list becomes the top-level "All of" group. Results of existing checks change in these cases:
  - A rule whose field or JSONPath is **missing** now fails with "<field> not found", for every operator except `notExists`. Before, negative rules (`notEquals`, `notContains`, `notIncludes`) on a missing field passed. Mark such a rule `optional` to skip it when the field is absent.
  - `exists` and `isNull` are separate: a field that is present with the value `null` exists.
  - No silent numeric coercion: a number rule compares numbers only. Migrated rules on text values and every migrated JSONPath rule use `expectedType: any`, which still accepts numeric text such as `"200"` for `200`, but never coerces `""`, `null`, `true` or a list.
  - A migrated JSONPath that can match several values (a wildcard, filter, slice or recursive descent) gets `match: every`: every matched value must satisfy the rule, and the failing item is reported. Before, the operator was applied to the list of matches.
  - An invalid regular expression or JSONPath, or a pattern with a backreference (`\1`), is rejected on save. Patterns are limited to 500 characters and are tested against at most 64 KiB of text. A pattern or JSONPath that needs too much work on a response is a rule error.
  - The limits of a rule (field 200, JSONPath 500, value 2000 characters, 100 rules per check item) apply to what the API takes and returns. A stored rule outside them still runs in full; the API returns it cut to the limit with `unreadable` saying what is too long, and a set of more than 100 rules ends with an `unreadable` entry that says how many are missing. Send the rules of the check item back unchanged, or leave `collectors` out, to keep what is stored. A write that changes them and still holds such an entry is refused. A stored rule whose operator does not exist is shown, and reports an error until you correct or remove it.
  - `legacyComparison` is kept only on a rule the stored check already has it on.
  - A rule that cannot be evaluated (invalid path, source is not JSON) is an **error**, a third state next to pass and fail, and fails closed with its severity.
- **Behavior** A rule or group can have severity `degraded`. A run whose only failing rules are degraded is **degraded** (amber), not unhealthy, and degraded runs count toward the degraded threshold only, never toward unhealthy. System health, status pages and the problems list show it as degraded (warning).
- **Behavior** A transport failure (DNS, connect, TLS, request, response, timeout) is recorded with the stage it happened in, separate from a failed rule.
- **Behavior** The HTTP collector reads at most 5 MiB of a response body (the byte count stays exact; `bodyTruncated` is set). The run viewer keeps the first 64 KiB of the body and the response headers (sensitive headers masked) for failing runs and for the last healthy run of each check, system, environment and location.

### incident

- **Access** New `incident.incident.operate` rule (capability "Respond to incidents"): declare, update and resolve incidents, post and edit your own updates and manage links without being able to edit or delete. Internal updates need `incident-internal.read` (or manage). Incidents follow a team's role on their systems: a team Responder on a system can create, acknowledge, post updates to and resolve its incidents, a team Editor can also change and delete them, and an incident linked only to private systems is hidden from callers who have no team role on any linked system. Creating an incident no longer needs an owning team (choosing one is optional).
- **API** Removed procedures `createAutoIncident` and `resolveAutoIncident` (nothing called them); use `createIncident` / `resolveIncident`.
- **API** `listIncidents` uses the platform pagination shape. The input is `{ limit (1 to 100, default 20), offset, status, systemId, includeResolved, query }` and the output is `{ items, total, limit, offset }` instead of `{ incidents }` (newest first; `total` is exact for team-scoped callers). Callers that need every incident page through with `collectAllPages` (backend) or `useAllPagesQuery` (frontend); see [Pagination](/checkstack/developer-guide/architecture/pagination/). Bulk and create inputs bound `title` (200), `description` and `message` (10000), `systemIds` and `ids` (200).
- **API** Every incident payload has required `number` and `reference` (`INC-<n>`); clients that construct incident objects must include them. `incident.get` accepts the reference in place of the id.

### integration

- **Access** New `integration.integration.read` (list providers and redacted connections) and `integration.integration.operate` (test a connection) rules; the Integrations pages open read-only for readers.
- **API** `getConnection`, `deleteConnection` and `testConnection` take `{ id }`; `updateConnection` takes `id` instead of `connectionId`. `updateConnection` validates the merged config against the provider schema (`BAD_REQUEST` with one issue per field) and answers `NOT_FOUND` only for a genuinely missing connection; other failures are no longer reported as `NOT_FOUND`.
- **API** `integration-script`: `script` is limited to 1000000 characters, shell `env` to 200 variables (key 128, value 65536) and `workingDirectory` to 4096.
- **API** Integration provider configs are bounded. Jira: connection `baseUrl` 2048, `email` 320, `apiToken` 4096; `summary` 255, `description` and comment bodies 32767, `jql` 8192, `fieldMappings` at most 100, connection, project and issue-type ids non-empty. Teams notification channel: `tenantId` non-empty, at most 255 and matching `[A-Za-z0-9._-]+` (it is interpolated into the token URL), `clientId` non-empty 255, `clientSecret` 4096. Teams connection: `webhookUrl` 4096, which replaces `tenantId`, `clientId` and `clientSecret`; post-message `title` 512, `body` 28000 (`teamId` and `channelId` are gone, the connection decides the channel). Webex: `botToken` 4096, `markdown` 7439 (the Webex message limit), `roomId` 512. Webhook: `url` 2048, `customHeaders` at most 100 (name 256, value 8192), `body` 10 MiB, `retryOnStatus` at most 20 integers 100 to 599.

### logstream, metricstream and tracestream

- **Access** New `logstream.stream.operate` rule for muting and unmuting log patterns.
- **Access** Streams follow the systems they are linked to. A team role on a linked system reads the stream, changing it or its links needs the Editor role on every linked system, and a stream linked only to private systems is hidden from callers without a team role. `setSystemLinks` now also requires that a caller without the global stream manage rule can manage each system they ADD (before, read access was enough). Links to a deleted system are removed.
- **API** Request ids (`id`, `streamId`, `patternId`, `sourceId`, `systemId`, `systemIds`, `satelliteId`, `teamId`) are bounded to 1 to 255 characters (trace ids up to 128); the log search `text` to 1024 characters; `severityBands` / `bands` to the six bands; trace `serviceName` / `spanName` filters to 256 / 1024 characters. A request that used to pass with an oversized value now fails with `BAD_REQUEST`.
- **API** Streams have an optional `environmentId`; `LogStream`, `MetricStream` and `TraceStream` outputs carry a required `environmentId` (`string | null`), so hand-built stream objects must set it.

### maintenance

- **Access** New `maintenance.maintenance.operate` rule (capability "Respond to maintenance"): close windows and post updates without scheduling or deleting. Internal updates need `maintenance-internal.read` (or manage). Maintenances follow a team's role on their systems: a Responder on any linked system closes the window and posts updates, an Editor on any linked system edits or deletes it, and a window linked only to private systems is hidden from callers with no team role on any of them. Creating a maintenance no longer needs an owning team.
- **API** `listMaintenances` uses the platform pagination shape. The input is `{ limit (1 to 100, default 20), offset, status, systemId, includeCompleted, query }` and the output is `{ items, total, limit, offset }` instead of `{ maintenances }` (latest start first). Page through with `collectAllPages` (backend) or `useAllPagesQuery` (frontend). Create, update and bulk inputs bound `title` (200), `description` and `message` (10000), `systemIds` and `ids` (200).

### navigation, triage and theme

- **Access** `triage.acknowledgement.manage` is replaced by `triage.issues.operate` (acknowledge problems; read access to the system is enough). `getIssues` and `getIssueCount` are public: a guest whose Anonymous role holds "View what needs attention" sees Home's "Needs attention" list with current issues of non-private systems, without detail text, owners, acknowledgements or snoozes. Guests without it keep the sign-in card.
- **API** `navigation.clearFindabilityData` returns `deletedRows` as an integer 0 or more (shape unchanged); `star`, `unstar`, `reorderStarred` and `setPreferences` inputs gained descriptions only.
- **API** `triage.getIssues` answers an open incident once in the new `spanningIssues`, also the urgent ones outside the scope shown (`inScope: false`); the per-system issue points at it with `spanningId`. `outsideScope` no longer counts a system whose only problems are listed there. Issues gained `severityLabel` and `updatedAt`.
- **API** `triage.searchWallLinkSystems` defaults `limit` to 25 and `offset` to 0 and caps `offset` at 100000; system, environment, team and link ids are limited to 255 characters.

### notification

- **Access** Team channels hear about incidents, maintenances and health checks only through the catalog systems they are about: a team channel gets such a message when the team may read one of those systems. These objects have no team grant of their own, so a grant on the incident, maintenance or check alone does not route its messages to a team channel.
- **API** `getRetentionSchema` is removed (the form renders from the settings schema). `getRetentionSettings` and `setRetentionSettings` keep their names and input; `setRetentionSettings` returns the saved settings instead of `{ success }`.
- **Access** `notification.notification.send.manage` is replaced by `notification.notification.operate` (send a notification to users).
- **API** `markAsRead` and `deleteNotification` take `id` instead of `notificationId`.
- **API** The subscription procedures are replaced by follows: `subscribe` and `unsubscribe` by `setFollow` and `unfollow`, `getSubscriptions` and `getGroups` by `listMyFollows`, `getMySubscriptionStatus` and `resolveSubscriptionInheritance` by `getFollowStates`, `listSubscriptionSpecs` by `listAlertTypes`, and `notifyForSubscription` by `notifyFollowers`. AI tools and MCP allow-lists that name the old tools must be updated.
- **API** Notification channel configs are bounded. SMTP: `port` an integer 1 to 65535, `host` 253, `username` 512, `password` 4096, `fromAddress` 320, `fromName` 256, layout `logoUrl` 2048, colors 64, `footerText` 1000. Webhook: `timeoutSeconds` an integer, `url` 2048, `signingSecret` 1024. Slack, Discord, Gotify and Backstage: URLs 2048, tokens 512 (Gotify) or 4096 (Backstage), Backstage `legacyEntityPrefix` (formerly `defaultEntityPrefix`) 256. Pushover: `apiToken` and `userKey` 512. Telegram: `botToken` 512, `chatId` non-empty and at most 128. Webex: `botToken` 4096, `personId` 512.
- **API** Delivery strategies can declare `contactResolution: { type: "identity" }` with a `personal` block; the notification contract gains the channel identity procedures (`getMyChannelIdentities`, `startChannelIdentityCode`, ...). `NotificationPayload` gains `alertType` and `thread.key`.

### pluginmanager

- **API** `events` is renamed `listEvents`.

### satellite

- **API** Satellite `name` and `region` are limited to 200 characters and `tags` to 50 entries of at most 200 characters.

### script-packages

- **Access** The Packages section opens read-only with `script-packages.read` (nine getters relaxed from manage to read; the registry token is exposed only as `hasAuthToken`); every control that changes something still needs `script-packages.manage`.
- **API** `getStorageConfig`, `listStorageBackends`, `setStorageBackend`, `migrateStorage`, `getStorageMigrationState`, `gcBlobs` and `getBlobGcState` were removed from `script-packages`; use the `storage` plugin (`getOverview`, `selectAdapter`, `startMove`, `runGc`).

### secrets

- **Access** `secrets.secret.use.manage` is renamed `secrets.secret-reference.operate` ("Use secrets in configuration"). The legacy id is still honored until the role migration.
- **API** `deleteSecret` takes `{ name, force? }` and rejects with `CONFLICT` a secret that is still referenced (including references the caller cannot see) unless `force: true`.
- **API** `setSecret` and `deleteSecret` authorize against the secret's team grants (`by: "id"`, `idParam: "name"`); callers without the global `secrets.secret.manage` rule need a grant on that secret. `listSecrets` items gain `rotateEveryDays`, `rotatedAt`, `rotationStatus` and `nextRotationAt`.
- **API** A `${{ secrets.NAME }}` reference in a secret env mapping is limited to 256 characters.

### slo

- **Access** SLOs follow their system: any role on the system reads its objectives, and creating, editing or deleting needs the Editor role on it (or the global SLO rule). The owning team is optional. An SLO of a private system is hidden from callers without a team role on it.
- **API** `SloDowntimeEvent.source` is always present (was optional). `getDowntimeEvents.limit` is 1 to 500, `getRecentMilestones.limit` 1 to 100, `getBulkObjectivesForSystems.systemIds` at most 1000, `getDailySnapshots` rejects a range longer than 3650 days and `excludedDependencyIds` accepts at most 200 ids.

### status-page

- **Access** Status pages follow the systems their widgets show. Reading needs a role on any shown system, editing needs the Editor role on every shown system, and a page showing only private systems is hidden from callers without a team role. Saving a layout that adds a system you cannot manage is refused unless you hold the global page manage rule.
- **Access** Publishing a page, custom domains and the subscriber list move to the new global `statuspage.publication.manage` rule ("Publish status pages"). Editing and unpublishing stay with `statuspage.page.manage`.
- **API** Public reads bound `slug` (200) and subscription tokens (500); `publishedEnvironmentIds`, subscription `categories` and `systemIds` are capped (200 / 20 / 500).

### telemetry

- **Access** The one-time grant backfill for migrated sources now also copies the roles a bound stream inherits from its systems, so a team whose access to the stream is only inherited keeps access to the migrated source.
- **Access** New `telemetry.source.operate` rule (test a connection). Rotating an ingest token or webhook secret needs the new admin rule `telemetry.source-credential.manage`; a team grant on a source alone no longer rotates its credential.
- **API** `intervalSeconds` on telemetry sources is limited to 1 to 86400; the Kubernetes events `namespace` to 253 and selectors and `apiServerUrl` to 2048 characters.

### tips

- **API** `reset.tipIds` has at most 500 entries.

## Related pages

- [API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/) for the policy from 1.0 on.
- [Upgrading to 1.0](/checkstack/user-guide/installation/upgrading-to-1-0/) for people who run Checkstack.
