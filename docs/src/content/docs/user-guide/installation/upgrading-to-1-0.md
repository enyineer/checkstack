---
title: Upgrading to 1.0
description: Every breaking change in Checkstack 1.0 grouped by plugin, for API clients and operators, with what to do instead and a pointer for plugin authors.
---

Checkstack 1.0 is the first stable release and every public package moves from 0.x to 1.0.0. This page lists the breaking changes in one place, grouped by plugin, so you can check your integrations and your runbooks before you upgrade. It complements the general [Upgrading](/checkstack/user-guide/installation/upgrading/) steps (pin the image tag, back up, read the release notes).

Who should read what:

- **API clients and MCP users** (scripts, the generated SDK, CI jobs): read "API paths and versions", then the **API** bullets of the plugins you call.
- **Plugin authors** (third-party backend, frontend and common packages): read [Upgrading to 1.0 for plugin authors](/checkstack/developer-guide/getting-started/upgrading-to-1-0/), which describes the 1.0 plugin API.
- **Operators**: read "Operator checklist" and the **Ops** bullets. Page addresses redirect, so bookmarks and stored notification links keep working.

> [!NOTE]
> From 1.0 on, a breaking change to an RPC contract ships as a new contract version served next to the old one, and a breaking change to any other public package is a major bump. See [API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/). The release notes and the per-package changelogs are the authoritative list; this page is the readable summary.

## API paths and versions

Every plugin contract is now versioned. The versioned paths are `/api/<plugin>/v1/...` and `/rest/<plugin>/v1/...`. The unversioned paths (`/api/<plugin>/...`, `/rest/<plugin>/...`) are a permanent alias of v1, so a client that only used paths and kept working procedure names needs no change. OAuth redirect URIs and the plugin HTTP handlers (OAuth callbacks, better-auth, WebSockets) are not versioned and keep their paths.

What does break an API client is a renamed or removed procedure, because the REST path and the oRPC envelope key follow the procedure name:

```bash
# 0.x
curl -H "Authorization: Bearer $TOKEN" "$BASE_URL/api/catalog/getSystems"

# 1.0 (the unversioned path still works as an alias of v1)
curl -H "Authorization: Bearer $TOKEN" "$BASE_URL/api/catalog/v1/listSystems"
```

If you use the generated SDK, regenerate it (`bun run generate:sdk`); it follows the contract version and marks deprecated procedures with `@deprecated`. AI tool names follow the procedure names too (`catalog.getSystemContacts` is now `catalog.listSystemContacts`), so saved prompts and MCP allow-lists that name a renamed tool must be updated.

Across all plugins, public inputs gained bounds (`.max()` on ids, names, descriptions, free text and arrays; integer ranges on limits and counts). A request that used to pass with an oversized value now fails validation with `BAD_REQUEST`. The per-plugin bullets below name the limits that matter.

Every id in a request (`id`, `ids`, `fooId`, `fooIds`) is a non-empty string of at most 255 characters, defined once as `ResourceIdSchema` (with `MAX_RESOURCE_ID_CHARS`) in `@checkstack/common`. A longer or empty id is rejected with `BAD_REQUEST`. Where a bullet below still says an id is limited to 200 characters, the limit is 255 in 1.0 (a loosening, so no valid request breaks). A repo-wide test (`scripts/id-bounds.test.ts`) fails when any contract input accepts an unbounded id, and `findUnboundedIdFields` from `@checkstack/common` lets a plugin author run the same check on their own contract.

## Plugin authors

Third-party plugins did not exist before 1.0, so there is no plugin migration list. The plugin API is stable from 1.0, and [Upgrading to 1.0 for plugin authors](/checkstack/developer-guide/getting-started/upgrading-to-1-0/) describes what a plugin looks like in 1.0: package layout, registration, access, labels, AI parity, testing and tooling. A runtime-installed plugin declares `checkstack.engines`, and the host refuses one whose range does not include this release, so a plugin built for another release stays out of the way instead of failing at boot.

## Operator checklist

- **Ops** The interface is redesigned in place with a new sidebar, top bar and breadcrumbs. There is no switch back. Every old page URL redirects with its query string (see [Navigation changes](/checkstack/user-guide/reference/navigation-changes/)), so bookmarks and links in stored notifications keep working, but anything that compares against the old path (scripted UI tests, wiki links you want to keep tidy) should use the new address.
- **Ops** Display text changed to sentence case across the UI and backend-registered names ("Create incident", "Avg response time", "Satellites" instead of "Fleet", "Log stream" for the log health-check strategy, "Sign out"). Ids, keys and stored values are unchanged; anything that matches the old text (e2e specs, scripted UI checks) must use the new text.
- **Ops** A system with no checks and no issues shows "No data" in its page header (it showed "Up"). A `minor` incident severity is shown as "Informational" everywhere; the stored and API value stays `minor`.
- **Ops** The favicon and document title change while the app is open when a system is degraded, down or in maintenance.
- **Ops** Emails use a new layout. The SMTP default button color is ink; a stored button color equal to the old blue default (`#3b82f6`) is treated as not customized and also becomes ink, a custom brand color is kept. Slack attachment colors use the new status hexes. A status page's brand color now colors links and the focus ring, not the primary button.
- **Ops** Plugin migrations build indexes on existing tables online automatically; there is nothing to run beforehand (see [Upgrading](/checkstack/user-guide/installation/upgrading/)).
- **Ops** The job queue works across several instances as documented, and the upgrade needs no action from you. Before 1.0, an install with the BullMQ queue used the in-memory queue again after every restart, so each pod ran all scheduled work on its own, and events reached only one of several receivers. Now every pod uses the selected backend from the start. Jobs and schedules that are still in Redis are taken over and run once, also while old and new pods run side by side, and finished jobs that 0.x never removed are deleted in the background. Jobs that waited there for a long time only clean up: nobody gets a message, page, call or webhook about the past, and no automation starts for it (see [After a downtime](/checkstack/user-guide/troubleshooting/faq/#what-happens-after-a-downtime)). Each pod needs three Redis connections for the queue, down from several hundred. When you change the queue backend or its configuration, waiting jobs and schedules move with it.
- **Ops** Cron and interval triggers of automations start when you save the automation, without a restart, and a tick runs only the automation it belongs to. Before 1.0 it started every enabled automation with the same kind of time trigger.
- **Ops** Alerts are now [problems](/checkstack/user-guide/concepts/problems/) with a lifecycle, so a source that keeps failing and recovering no longer sends a message per flip. A flapping source sends four messages in all on one problem: `opened`, `recovered` (the first close), `flapping`, and one final `recovered` once it stayed healthy. Update runbooks or chat filters that counted on one message per state change.
- **Ops** If your SAML IdP sends a transient NameID, switch it to a persistent one before upgrading (see the sign-in note below and [auth](#auth)).
- **Ops** The 1.0 release tightened limits on many configuration fields (authentication strategies such as LDAP, SAML and GitHub, integration connections, notification channels, queue and cache settings, health-check strategies). A configuration saved by 0.x that exceeds a new limit still loads after the upgrade, so nobody is locked out. Checkstack logs one warning per configuration naming the plugin, the config id and the field paths ("exceeds the 1.0 limit; save the config to fix"). Open the configuration and save it to bring it within the limit; a new value that exceeds the limit is rejected on save.
- **Ops** Notification subscriptions are replaced by **following**. Users follow a system, a group, an incident, a maintenance window, a health check, a satellite, the SLO digest, or everything of one alert type, with one **Follow** button wherever the thing is shown (see [Notifications](/checkstack/user-guide/concepts/notifications/#who-gets-what-following)). On the first start every existing subscription becomes a follow of the same system or group for the same alert type, automatically and once, so nobody gains or loses a notification. Settings > Personal > Notification settings > **Subscriptions** is now **Following**, at the same URL (`/settings/notifications/subscriptions`). Plugin authors: see [Follows and alert types](/checkstack/developer-guide/backend/notifications/follows/).
- **Ops** Settings are reorganized into Personal, Organization and Platform. GitOps secrets are managed on **Settings > Organization > Secrets**.
- **Ops** Visitors who are not signed in see nothing by default. The Anonymous role no longer gets read access to systems, groups, environments, health check status, incidents, maintenances, SLOs, anomalies and dependencies automatically, and the upgrade removes those grants from it once. Published status pages, wall links and the right to open public dashboards keep working. If guests should see data (for example the panels of a public dashboard), add the rules back to the Anonymous role under **Settings > Organization > Teams and access > Roles** (or apply a guest preset under **Guest access**); they are not re-added on later upgrades. The sidebar only lists pages the visitor may open, and live updates reach a guest's browser only for data the Anonymous role may read.
- **Ops** Roles now hold capabilities instead of a flat list of access rules, and the upgrade converts your roles automatically on the first start. Nobody gains or loses access except in the cases listed here. It runs once, under a database lock, so several pods starting together are safe, and it logs one line per converted role. What happens:
  - Every custom role keeps exactly the access it had. Rules that a whole capability covers become that capability; any leftover rule stays on the role as an "extra rule". The role keeps no base preset (`none`).
  - The built-in `users` role is gone. If it only held what the Viewer preset holds, its members (users and applications) move to Viewer and the role is removed. If you had customized it (added rules, or removed a default), it stays as a custom role named "Users" with exactly its access, and new users get Viewer.
  - New users, users created by an admin and first-time external logins get Viewer. Viewer is computed from every view-level capability on your instance, so if your old `users` role was uncustomized, its members now also see anything viewable that your old defaults did not cover (a view capability a plugin added since). LDAP and SAML group mappings that named `users` now mean Viewer. Dashboards that were visible to the `users` role become visible to Viewer.
  - The Admin role is the wildcard `*` and the Viewer, Responder and Editor presets are read-only and computed live. Editing one is no longer possible; create a custom role that starts from it.
  - The Anonymous role is converted exactly. Rules no public endpoint uses (granting them never had an effect) are dropped, and only guest-safe capabilities can be granted to it from now on. See [Teams and access](/checkstack/user-guide/concepts/teams-and-access/#guest-access) for the guest presets.
  - Seven access rules were merged or renamed, and grants are rewritten in place (see the plugin sections): `auth.users.create.manage` to `auth.users.manage`; `auth.roles.create.manage`, `auth.roles.update.manage` and `auth.roles.delete.manage` to `auth.roles.manage`; `ai.skill-create.manage` to `ai.skill.manage`; `triage.acknowledgement.manage` to `triage.issues.operate`; `dependency.map.read` to `dependency.dependency.read`; `secrets.secret.use.manage` to `secrets.secret-reference.operate`; and `notification.notification.send.manage` to `notification.notification.operate`.
- **Ops** Where the access-rule merges widen access: a role that held only ONE of `auth.roles.create.manage`, `auth.roles.update.manage` or `auth.roles.delete.manage` now holds `auth.roles.manage` and can do all three. A role that held `dependency.map.read` (and not `dependency.dependency.read`) can now also read dependencies, because the map and the list are one view. A role that held `notification.notification.send.manage` now holds `notification.notification.operate`, which sits on the Responder level. Check these roles under Settings > Organization > Teams and access > Roles after the upgrade.
- **Ops** Teams own systems and attached things follow. A team's role on a system now applies to what is attached to it, for incidents, maintenances, health checks and SLOs (dependencies, system dashboards, streams and status pages follow too; automations are not attached to a system and keep their own grants). This is additive: nobody loses a grant. A team that is Viewer, Responder or Editor of a system can now also read, operate or change the incidents, maintenances, health check assignments and SLOs linked to it without a grant on each one. Maintenances follow the "any linked system" rule like incidents; health checks and SLOs follow the "every linked system" rule for changes. Creating an incident, maintenance or SLO no longer asks for an owning team when the creator's team already has a role on the system. Existing per-resource grants keep working next to what is inherited.
- **Ops** Team roles are now four: Viewer, Responder, Editor and Owner. Responder is new (read and operate: acknowledge, post updates, resolve, run) and sits between Viewer and Editor. Existing Viewer, Editor and Owner grants keep their meaning. Sharing a resource with other teams (the Team access editor, Scope to team) now needs the **Owner** role on it (or the global manage rule or `auth.teams.manage`); an Editor team can no longer add or remove other teams. Check which team owns the resources you delegate. The operate level of a rule used to be treated as manage for team grants; it now maps to Responder, so a team Editor still passes and a team Viewer does not.
- **Ops** A private system now hides everything attached to it, not just the system. An incident whose linked systems are all private is hidden from a caller who holds the global incident read rule but has no team role on any of those systems. An incident that also touches a system that is not private stays visible. If an operator reported "I can no longer see incident X", check whether its systems are private.
- **Ops** Role changes are checked against what the person making them holds: you can only grant capabilities you hold yourself, you cannot change the access of a role you hold, and the last admin cannot be removed or demoted.
- **Ops** Sign-ins are never linked to an existing user by email any more. The LDAP and SAML setting `Link Existing Accounts By Email` is removed (stored configurations are migrated and the field dropped), and GitHub no longer links implicitly. An LDAP, SAML or GitHub sign-in whose external identity is not connected yet but whose email belongs to an existing user now creates a **link request**. The owner of the existing account can approve it on the waiting page with a code sent to their verified email or a linked chat account, or an administrator approves it under Settings > Organization > Teams and access > **Link requests**; users can avoid it by connecting the method themselves under Settings > Profile > **Sign-in methods**. Identities that already signed in keep working unchanged. Users an administrator created who never signed in are connected on their first sign-in. If your SAML IdP sends a **transient** NameID, switch it to a persistent one, or every sign-in of an existing user becomes a new link request. See [Connect sign-in methods](/checkstack/user-guide/guides/connect-sign-in-methods/).
- **Ops** Email addresses are now marked verified when a user signs in through LDAP, SAML or GitHub and the provider asserts exactly the stored address (never for `@ldap.local` placeholders). Administrators can mark addresses verified (single or bulk, audited) under Settings > Organization > Teams and access > Users.
- **Ops** Disabling a sign-in strategy is refused unless at least one platform administrator has another enabled sign-in method connected. If everyone is locked out, run `bun run auth:break-glass enable-password-login` where the backend runs (see [Break-glass CLI](/checkstack/user-guide/guides/connect-sign-in-methods/#break-glass-cli)).
- **Ops** Opt-in anonymous usage reporting is new. Nothing is sent until a platform administrator chooses a level, which the first administrator to sign in is asked to do (a dialog that can be postponed). To decide for every instance up front, set `CHECKSTACK_USAGE_REPORTING=off|basic|usage|errors`; `DO_NOT_TRACK=1` forces `off`. An environment value means nobody is asked. Outbound HTTPS to `usage.checkstack.dev` is needed only when you opt in (override with `CHECKSTACK_USAGE_REPORTING_ENDPOINT`). See [Usage reporting](/checkstack/user-guide/reference/usage-reporting/).

## Plugins

### ai

- **Access** `ai.skill-create.manage` is removed; use `ai.skill.manage` (create, edit and delete skills). `ai.chat.read`, `ai.skill.read` and `ai.memory.read` are now granted to signed-in users by default, so every Viewer can chat; the assistant can only use tools the person's own access allows.
- **API** `listConversations` takes an optional `{ limit }` (default 100, maximum 200) and is bounded.
- **API** The `system_issues` AI tool keeps its name but is the projection of `triage.getIssues`: it returns `groups` per system with `issues`, plus `checkedSources`, `inaccessibleSources` and `failedSources`.
- **Ops** The Assistant is a right-hand panel (Ctrl+J / Cmd+J) and the full view `/assistant` is no longer a sidebar entry. `/api/ai/chat` accepts an optional `pageContext` on a user turn.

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
- **API** New `getCapabilities` (the capability catalog grouped by feature, with presets and guest presets), `previewRoleChange` (dry run of a role change: every validation issue, capabilities gained and lost, affected users) and `getReplacedRoles` (service use). `createCustomRole` and `updateCustomRole` take `basePreset`, `addedCapabilities`, `removedCapabilities` and `extraRules`. `getRoles` now returns `kind` (`preset`, `custom` or `anonymous`), `basePreset`, `capabilities` (`added`, `removed`, `effective`) and `extraRules` next to the existing fields. The deprecated flat-list `createRole` and `updateRole` procedures are removed (also from the SDK and the AI tools); use `createCustomRole` and `updateCustomRole`. New AI tool `auth.proposeRole` and the "Designing roles" guidance.
- **API** New `myAccessibleTypes` (`{ action?: "read" | "operate" | "manage", objectGrantsOnly?: boolean }`) lists the types the caller holds team grants on at a level; `myManageableTypes` is unchanged.
- **API** New `explainAccess` (`{ principal, target }`): why a user, application, guest, role or team can or cannot do something, with the sources, the blockers and the cheapest fix. Additive. A user may explain themselves; explaining others needs `auth.roles.read` plus `auth.users.read` or `auth.teams.read`.
- **API** Team roles gain `responder`: `writeRelation` takes `viewer`, `responder`, `editor` or `owner`, and the relation outputs of `listObjectRelations`, `listObjectRelationsBulk` and `listSubjectRelations` can return `responder`. The action inputs of `check`, `listAccessibleObjectIds`, `listMyAccessibleResources` and `hasAnyTypeGrant` accept `operate` (and `check` accepts `share`). `canCreate` takes an optional `parentAction`, `listObjectsForTeams` an optional `inheritedAction`. All additive.
- **API** `accessRules` is renamed `getMyAccessRules` (`/api/auth/v1/getMyAccessRules`).
- **API** `deleteUser`, `deleteRole`, `deleteApplication`, `regenerateApplicationSecret` and `deleteTeam` take `{ id }` instead of a bare string.
- **API** The session and token inputs (`revokeMySession`, `revokePersonalAccessToken`, `listUserSessions`, `revokeUserSession`, `revokeAllUserSessions`, `deleteOAuthClient`) bound `id`, `userId` and `clientId` to 1 to 255 characters.
- **API** `getEnabledStrategies` no longer returns the legacy `type` field; use `clientFlow`. It now returns `supportsConnect`.
- **API** `upsertExternalUser` (service) drops `linkExistingAccountsByEmail` and never links by email. Its output is now a union on `outcome`: `signed-in` (`userId`, `created`, `linked`) or `link-pending` (`linkFlowToken`) for a pending link request; a denied request fails with `FORBIDDEN`. New optional inputs `linkIntent` and `emailIsPlaceholder`. New anonymous procedures `getPendingLinkByCode`, `sendLinkCode` and `confirmLinkCode` and user procedures `getMyLinkRequest` and `reportLinkRequestNotMe` serve the approve-with-a-code flow; the new table `auth_account_link_flows` holds its browser flows (hashed tokens, 30 minutes). Auth strategies set `supportsLinkIntent` to support Connect (see [Custom auth plugins](/checkstack/developer-guide/security/custom-auth-plugins/#supporting-connect)).
- **API** New `listMySignInMethods`, `createLinkIntent`, `markEmailVerified`, `listAccountLinkRequests`, `decideAccountLinkRequests` and `getIdentityAuditLog`. `getUsers` returns `emailVerified` and `invitedPending`; `getCurrentUserProfile` returns `emailVerified` and `emailIsPlaceholder`. `updateStrategy` fails with `PRECONDITION_FAILED` when disabling a strategy would lock every administrator out.
- **Ops** LDAP strategy configuration is version 5 and SAML version 4 (the email-linking field is dropped on the first load).
- **Ops** SAML sign-ins are matched to users by NameID. Configure the IdP to send a **persistent** NameID: with a transient one every sign-in of an existing user becomes a new link request.
- **API** Stricter input bounds: ids 1 to 255 characters (`ResourceIdSchema`), names 100, descriptions 500, passwords 1024, and relation and access-rule arrays are capped.
- **Ops** `/auth/settings?tab=*` redirects to the matching Settings section (Profile, API tokens, Teams and access, Sign-in).
- **Ops** The account menu no longer holds the theme, reduce motion and density toggles; they are on Settings > Personal > Appearance.
- **API** Strategy configs are bounded (a config saved by 0.x that exceeds a limit keeps loading until it is saved again; see the Operator checklist). LDAP: `url` 2048; `bindDN`, `baseDN`, `searchFilter` 1024; `bindPassword` 4096; attribute names (`usernameAttribute`, `attributeMapping.*`, `groupMapping.memberOfAttribute`) 128; `groupMapping.mappings` at most 500 entries with a non-empty `directoryGroup` (1024) and `checkstackRole` (128); `tlsOptions.ca` 65536; `timeout` an integer 100 to 120000 ms. SAML: `idpMetadataUrl` and `idpSingleSignOnUrl` 2048; `idpMetadata` 1048576; `idpEntityId` 1024; `spEntityId` non-empty (1024); certificate and key fields 65536; attribute mappings and `groupMapping.groupAttribute` 512; `groupMapping.mappings` at most 500 entries with a non-empty group and role. GitHub: `clientId` 512, `clientSecret` 1024.

### automation

- **Ops** Automations are not attached to a system, so team roles on a system do not reach them. They keep the global rules and direct team grants.
- **Access** New `automation.automation.operate` rule: `manualRun` (Run now) and `cancelRun` no longer need manage. Per-automation run history opens with a team grant on the automation.
- **Ops** Automation trigger, action and event display names are sentence case ("Create incident", "System created").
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
- **Behavior** Home has no Dashboard view and no built-in home dashboard any more. Users pin any number of dashboards below the triage list; Home shows none by default. Your saved home dashboard becomes your first pin, and the organization-wide home dashboard becomes the first default pin for everyone without their own.
- **API** `getHomeDashboard`, `setMyHomeDashboard`, `resetMyHomeDashboard` and `setGlobalHomeDashboard` are removed. Use `getHomePins`, `setMyHomePins` (the complete ordered list), `resetMyHomePins` and `setGlobalHomePins`.
- **Access** The default pins for everyone need the new `dashboards.home.manage` rule instead of `dashboards.dashboard.manage`. Pinning your own needs only sign-in. `listDashboards` and `getDashboard` answer team-grant-only callers. New `getPublicAccessGaps` and a warning in the editor when a public dashboard has a data source guests cannot use.
- **API** Dashboard, system and team ids in inputs are limited to 255 characters.
- **Ops** Dashboards use the shell's global time range; the dashboard page no longer renders its own time controls.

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
- **Ops** Applying a `Healthcheck` through GitOps goes through the same duplicate guard as the API; a duplicate fails the reconcile with the collector's message.
- **Ops** The GitOps status page pages through the Sync errors and Orphaned lists (Previous / Next) instead of showing only the first 100 entries.

### healthcheck

- **API** `setPlatformNotificationDefaults` returns the saved defaults instead of nothing; the input and `getPlatformNotificationDefaults` are unchanged.
- **Ops** The "healthy after N successes" threshold (`minSuccessCount`) is replaced by a **recovery time**: a failing check opens a problem, which closes once the check stayed healthy for the recovery time. The upgrade turns an assignment's N into N - 1 check intervals (clamped to 1 minute .. 24 hours); the default N = 1 becomes Automatic (twice the interval, 2 to 30 minutes). GitOps manifests use `recoverySeconds` (see [Problems and recovery time](/checkstack/user-guide/concepts/health-checks/#problems-and-recovery-time)).
- **Access** New `healthcheck.healthcheck.operate` rule: pause, resume and run now no longer need manage or manage on the system. Opening a check's configuration needs configuration read, which is an operate-level capability (Viewers see status only). `getSystemAssociations` and `getBulkAssignedHealthCheckCounts` need only the health status rule.
- **Access** Health checks follow their systems. A team's role on a system covers the checks assigned to it: Viewer reads the check and its assignments, Responder pauses, resumes and runs it, Editor changes it. A check assigned to several systems needs the role on every one of them for changes, and any one for reading. A check assigned only to private systems is hidden from callers without a team role. The assignment list shows a Viewer only the rows of systems they can read.
- **API** Input field `configId` is renamed `configurationId` on `getConfigurationAssignments`, `resolveEnqueueEnvironments` and `disassociateSystem`.
- **API** `getBulkSystemHeartbeat`: input fields `from` / `to` are renamed `startDate` / `endDate`.
- **API** `getHistory` and `getDetailedHistory` require `limit` to be an integer 1 to 100 (default 10) and `offset` an integer 0 or more; `getRunsForAnalysis.limitPerAssignment` must be an integer 1 to 1000; `maxBuckets` and `targetPoints` must be integers; the bulk reads (`getBulkAssignedHealthCheckCounts`, `getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHealthMatrix`, `getBulkHealthState`) accept at most 1000 system ids (`MAX_BULK_SYSTEM_IDS`).
- **API** Create and update configuration bound `name` (200), `strategyId` (200), `collectors` (50), per-collector `assertions` (100), `satelliteIds` (100) and `environmentIds` (200). The bulk reads (`getBulkAssignedHealthCheckCounts`, `getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHealthMatrix`, `getBulkHealthState`) accept at most 1000 `systemIds` (`MAX_BULK_SYSTEM_IDS`).
- **API** Strategy and collector configs of every `healthcheck-*-backend` plugin, `collector-hardware-backend` and the log, metric and trace stream strategies are bounded, and a stored config or GitOps manifest above a limit is rejected on save: hostnames 253, URLs 2048, identifiers (user, database, service, container, job, node) 255, credentials 1024, PEM material 65536, paths and OIDs 1024, commands and queries 10000, scripts and request bodies 100000, header names 256 and values 8192, list and record entries 100, timeouts an integer 100 to 600000 ms, Redis database 0 to 255, TLS `minDaysUntilExpiry` 0 to 3650, collector windows at most 86400 s. Secret and templatable markers are unchanged.
- **API** `createConfiguration`, `updateConfiguration` and `createAndAssign` reject a duplicate with `CONFLICT` when the collector reports one (currently one alert per log pattern: same stream and pattern).
- **API** Removed procedures `getAssignmentsForSatellite` and `ingestSatelliteResult` (the satellite bridge replaces them).
- **API** AI tools renamed: `healthcheck.notifySystemSubscribers` is `healthcheck.notifySystemFollowers`, and `healthcheck.notifySystemGroupSubscribers` is `healthcheck.notifySystemGroupFollowers`. The group variant reaches people who follow the group itself or everything, not people who follow only one system of the group.
- **Ops** Strategy, collector and chart metric names are sentence case. The log, metric and trace stream strategies are named "Log stream", "Metric stream" and "Trace stream".
- **Behaviour** Rules (assertions) use model v2. Stored rule lists migrate automatically on upgrade: each rule gets a stable id, `severity: unhealthy`, `optional: false` and an explicit `expectedType`, and the list becomes the top-level "All of" group. Results of existing checks change in these cases:
  - A rule whose field or JSONPath is **missing** now fails with "<field> not found", for every operator except `notExists`. Before, negative rules (`notEquals`, `notContains`, `notIncludes`) on a missing field passed. Mark such a rule `optional` to skip it when the field is absent.
  - `exists` and `isNull` are separate: a field that is present with the value `null` exists.
  - No silent numeric coercion: a number rule compares numbers only. Migrated rules on text values and every migrated JSONPath rule use `expectedType: any`, which still accepts numeric text such as `"200"` for `200`, but never coerces `""`, `null`, `true` or a list.
  - A migrated JSONPath that can match several values (a wildcard, filter, slice or recursive descent) gets `match: every`: every matched value must satisfy the rule, and the failing item is reported. Before, the operator was applied to the list of matches.
  - An invalid regular expression or JSONPath, or a pattern with nested repetition or a backreference, is rejected on save. Patterns are limited to 500 characters and are tested against at most 64 KiB of text.
  - A rule that cannot be evaluated (invalid path, source is not JSON) is an **error**, a third state next to pass and fail, and fails closed with its severity.
- **Behaviour** A rule or group can have severity `degraded`. A run whose only failing rules are degraded is **degraded** (amber), not unhealthy, and degraded runs count toward the degraded threshold only, never toward unhealthy. System health, status pages and the problems list show it as degraded (warning).
- **Behaviour** A transport failure (DNS, connect, TLS, request, response, timeout) is recorded with the stage it happened in, separate from a failed rule.
- **Behaviour** The HTTP collector reads at most 5 MiB of a response body (the byte count stays exact; `bodyTruncated` is set). The run viewer keeps the first 64 KiB of the body and the response headers (sensitive headers masked) for failing runs and for the last healthy run of each check, system, environment and location.

### incident

- **Access** New `incident.incident.operate` rule (capability "Respond to incidents"): declare, update and resolve incidents, post and edit your own updates and manage links without being able to edit or delete. Internal updates need `incident-internal.read` (or manage). Incidents follow a team's role on their systems: a team Responder on a system can create, acknowledge, post updates to and resolve its incidents, a team Editor can also change and delete them, and an incident linked only to private systems is hidden from callers who have no team role on any linked system. Creating an incident no longer needs an owning team (choosing one is optional).
- **API** Removed procedures `createAutoIncident` and `resolveAutoIncident` (nothing called them); use `createIncident` / `resolveIncident`.
- **API** `listIncidents` uses the platform pagination shape. The input is `{ limit (1 to 100, default 20), offset, status, systemId, includeResolved, query }` and the output is `{ items, total, limit, offset }` instead of `{ incidents }` (newest first; `total` is exact for team-scoped callers). Callers that need every incident page through with `collectAllPages` (backend) or `useAllPagesQuery` (frontend); see [Pagination](/checkstack/developer-guide/architecture/pagination/). Bulk and create inputs bound `title` (200), `description` and `message` (10000), `systemIds` and `ids` (200).
- **API** Every incident payload has required `number` and `reference` (`INC-<n>`); clients that construct incident objects must include them. `incident.get` accepts the reference in place of the id.

### integration

- **Access** New `integration.integration.read` (list providers and redacted connections) and `integration.integration.operate` (test a connection) rules; the Integrations pages open read-only for readers.
- **API** `getConnection`, `deleteConnection` and `testConnection` take `{ id }`; `updateConnection` takes `id` instead of `connectionId`. `updateConnection` validates the merged config against the provider schema (`BAD_REQUEST` with one issue per field) and answers `NOT_FOUND` only for a genuinely missing connection; other failures are no longer reported as `NOT_FOUND`.
- **API** `integration-script`: an inline script result is read from `id` only (the `externalId` alias is no longer accepted); `script` is limited to 1000000 characters, shell `env` to 200 variables (key 128, value 65536) and `workingDirectory` to 4096.
- **API** Integration provider configs are bounded. Jira: connection `baseUrl` 2048, `email` 320, `apiToken` 4096; `summary` 255, `description` and comment bodies 32767, `jql` 8192, `fieldMappings` at most 100, connection, project and issue-type ids non-empty. Teams (also the Teams notification channel): `tenantId` non-empty, at most 255 and matching `[A-Za-z0-9._-]+` (it is interpolated into the token URL), `clientId` non-empty 255, `clientSecret` 4096; post-message `teamId` / `channelId` 512, `title` 512, `body` 28000. Webex: `botToken` 4096, `markdown` 7439 (the Webex message limit), `roomId` 512. Webhook: `url` 2048, `customHeaders` at most 100 (name 256, value 8192), `body` 10 MiB, `retryOnStatus` at most 20 integers 100 to 599.

### logstream, metricstream and tracestream

- **Access** New `logstream.stream.operate` rule for muting and unmuting log patterns.
- **Access** Streams follow the systems they are linked to. A team role on a linked system reads the stream, changing it or its links needs the Editor role on every linked system, and a stream linked only to private systems is hidden from callers without a team role. `setSystemLinks` now also requires that a caller without the global stream manage rule can manage each system they ADD (before, read access was enough). Links to a deleted system are removed.
- **API** Request ids (`id`, `streamId`, `patternId`, `sourceId`, `systemId`, `systemIds`, `satelliteId`, `teamId`) are bounded to 1 to 255 characters (trace ids up to 128); the log search `text` to 1024 characters; `severityBands` / `bands` to the six bands; trace `serviceName` / `spanName` filters to 256 / 1024 characters. A request that used to pass with an oversized value now fails with `BAD_REQUEST`.
- **API** Streams have an optional `environmentId`; `LogStream`, `MetricStream` and `TraceStream` outputs carry a required `environmentId` (`string | null`), so hand-built stream objects must set it.
- **Ops** "View trace" links open the trace in Explore > Signals instead of the trace stream's page. The stream plugins no longer add sidebar entries; streams are managed under **Settings > Organization > Telemetry**. Old `/logstream`, `/metricstream`, `/tracestream` URLs redirect.

### maintenance

- **Access** New `maintenance.maintenance.operate` rule (capability "Respond to maintenance"): close windows and post updates without scheduling or deleting. Internal updates need `maintenance-internal.read` (or manage). Maintenances follow a team's role on their systems: a Responder on any linked system closes the window and posts updates, an Editor on any linked system edits or deletes it, and a window linked only to private systems is hidden from callers with no team role on any of them. Creating a maintenance no longer needs an owning team.
- **API** `listMaintenances` uses the platform pagination shape. The input is `{ limit (1 to 100, default 20), offset, status, systemId, includeCompleted, query }` and the output is `{ items, total, limit, offset }` instead of `{ maintenances }` (latest start first). Page through with `collectAllPages` (backend) or `useAllPagesQuery` (frontend). Create, update and bulk inputs bound `title` (200), `description` and `message` (10000), `systemIds` and `ids` (200).

### navigation, triage and theme

- **Access** `triage.acknowledgement.manage` is replaced by `triage.issues.operate` (acknowledge problems; read access to the system is enough). `getIssues` and `getIssueCount` are public: a guest whose Anonymous role holds "View problems" sees Home's "Needs attention" list with current issues of non-private systems, without detail text, owners, acknowledgements or snoozes. Guests without it keep the sign-in card.
- **API** `navigation.clearFindabilityData` returns `deletedRows` as an integer 0 or more (shape unchanged); `star`, `unstar`, `reorderStarred` and `setPreferences` inputs gained descriptions only.
- **API** `triage.searchWallLinkSystems` defaults `limit` to 25 and `offset` to 0 and caps `offset` at 100000; system, environment, team and link ids are limited to 255 characters.

### notification

- **Access** Team channels hear about incidents, maintenances and health checks only through the catalog systems they are about: a team channel gets such a message when the team may read one of those systems. These objects have no team grant of their own, so a grant on the incident, maintenance or check alone does not route its messages to a team channel.
- **API** `getRetentionSchema` is removed (the form renders from the settings schema). `getRetentionSettings` and `setRetentionSettings` keep their names and input; `setRetentionSettings` returns the saved settings instead of `{ success }`.
- **Access** `notification.notification.send.manage` is replaced by `notification.notification.operate` (send a notification to users).
- **API** `markAsRead` and `deleteNotification` take `id` instead of `notificationId`.
- **API** The subscription procedures are replaced by follows: `subscribe` and `unsubscribe` by `setFollow` and `unfollow`, `getSubscriptions` and `getGroups` by `listMyFollows`, `getMySubscriptionStatus` and `resolveSubscriptionInheritance` by `getFollowStates`, `listSubscriptionSpecs` by `listAlertTypes`, and `notifyForSubscription` by `notifyFollowers`. AI tools and MCP allow-lists that name the old tools must be updated.
- **Ops** `/notification/settings` redirects to Settings > Personal > Notification settings; channels, retention and delivery attempts are under Settings > Organization > Notification routing.
- **API** Notification channel configs are bounded. SMTP: `port` an integer 1 to 65535, `host` 253, `username` 512, `password` 4096, `fromAddress` 320, `fromName` 256, layout `logoUrl` 2048, colors 64, `footerText` 1000. Webhook: `timeoutSeconds` an integer, `url` 2048, `signingSecret` 1024. Slack, Discord, Gotify and Backstage: URLs 2048, tokens 512 (Gotify) or 4096 (Backstage), Backstage `legacyEntityPrefix` (formerly `defaultEntityPrefix`) 256. Pushover: `apiToken` and `userKey` 512. Telegram: `botToken` 512, `chatId` non-empty and at most 128. Webex: `botToken` 4096, `personId` 512.
- **Ops** Backstage reaches people only at a proven Backstage user (see [Send alerts to Backstage](/checkstack/user-guide/guides/send-alerts-to-backstage/)). A user ref saved in the channel settings keeps working. The user ref the old release guessed from a person's email stays active only when the catalog confirms it for that person's verified email; everyone else gets a suggestion and an in-app prompt, and receives nothing in Backstage until they confirm. The Backstage per-user settings form is gone, `defaultEntityPrefix` is now `legacyEntityPrefix` (used only by that upgrade check), and new optional fields `oauthClientId`, `oauthClientSecret` and `useClientIdMetadataDocument` enable Sign in with Backstage.
- **API** Delivery strategies can declare `contactResolution: { type: "identity" }` with a `personal` block; the notification contract gains the channel identity procedures (`getMyChannelIdentities`, `startChannelIdentityCode`, ...). `NotificationPayload` gains `alertType` and `thread.key`.

### pluginmanager

- **API** `events` is renamed `listEvents`.

### satellite

- **API** Satellite `name` and `region` are limited to 200 characters and `tags` to 50 entries of at most 200 characters.

### script-packages

- **Access** The Packages section opens read-only with `script-packages.read` (nine getters relaxed from manage to read; the registry token is exposed only as `hasAuthToken`); every control that changes something still needs `script-packages.manage`.
- **Ops** The script sandbox is a section of **Settings > Platform > Script packages** (`/settings/script-packages/sandbox`), not a separate sidebar entry.
- **Ops** Package archives moved to the new [Storage](/checkstack/user-guide/guides/configure-storage/) settings (**Settings > Platform > Storage**). The "Storage backend" selector, migrate and cleanup controls and the `CHECKSTACK_SCRIPT_PACKAGES_S3_*` variables are gone from the Script packages page. Archives stored in Postgres, or in S3 while those variables are still set, are imported automatically at startup (the old data is left in place). To keep using S3 afterwards, set up the S3-compatible adapter in **Settings > Platform > Storage** and move the files.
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

### storage

- **Ops** New platform plugin. Small files default to Postgres; large files (speech models, engine downloads) never use Postgres and need an S3-compatible bucket or a folder chosen in **Settings > Platform > Storage**. With several instances and the local-folder adapter, mount the same shared volume on every instance: the page warns when instances cannot see each other.

### telemetry

- **Access** The one-time grant backfill for migrated sources now also copies the roles a bound stream inherits from its systems, so a team whose access to the stream is only inherited keeps access to the migrated source.
- **Access** New `telemetry.source.operate` rule (test a connection). Rotating an ingest token or webhook secret needs the new admin rule `telemetry.source-credential.manage`; a team grant on a source alone no longer rotates its credential.
- **API** `intervalSeconds` on telemetry sources is limited to 1 to 86400; the Kubernetes events `namespace` to 253 and selectors and `apiServerUrl` to 2048 characters.

### tips

- **API** `reset.tipIds` has at most 500 entries.

## Where to find the full list

Every package lists its breaking changes under a `BREAKING CHANGES:` heading in its changelog and in the GitHub release notes. For the policy that governs future changes, see [API versioning and stability](/checkstack/developer-guide/architecture/api-versioning/). For where each page moved, see [Navigation changes](/checkstack/user-guide/reference/navigation-changes/).
