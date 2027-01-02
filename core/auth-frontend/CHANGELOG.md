# @checkstack/auth-frontend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/ui@2.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/frontend-api@1.0.1
  - @checkstack/tips-common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Every picker uses `null` for "nothing selected", so the state of one picker fits the next.

  BREAKING CHANGES:

  - `ResourcePicker`, `DateTimePicker` and `ConnectorTypePicker` in `@checkstack/ui` take `null` instead of `undefined` while nothing is selected, and `ResourcePicker` and `DateTimePicker` report it the same way in `onChange`.
  - `ScopedResourcePicker` in `@checkstack/auth-frontend` does the same when it picks one resource.
  - The wall-link environment and target pickers (`WallLinkEnvironmentPickerProps`, `WallLinkTargetPickerProps`) take and report `null`.

- fe5dedc: `auth-frontend` no longer depends on `@checkstack/incident-common`, `@checkstack/maintenance-common` or `@checkstack/healthcheck-common`. Following the dependency-direction rule, the "who can change this" indicator on the incident, maintenance and health-check detail pages is now contributed by the owning plugin instead of by auth. `incident-frontend`, `maintenance-frontend` and `healthcheck-frontend` fill their own `IncidentDetailsSlot`, `MaintenanceDetailsSlot` and `HealthCheckConfigDetailsSlot` with auth's `ResourceManagedBy`, keyed on their own `*ResourceTypes` constant. Behaviour is unchanged for a normal install.

  BREAKING CHANGES:

  - the slot extension ids changed from `auth.incident.access-meta`, `auth.maintenance.access-meta` and `auth.healthcheck.config-access-meta` to `incident.access-meta`, `maintenance.access-meta` and `healthcheck.config-access-meta`. Anything that looked these extensions up by id must use the new ids. The indicator now appears only when the owning domain frontend is loaded, which is always the case when its detail page exists.

- fe5dedc: Platform frontends no longer depend on `@checkstack/catalog-common`. Following the dependency-direction rule, the catalog now plugs into the platform instead of the platform reaching into the catalog. Behaviour is unchanged for a normal install.

  - `status-page-common` adds `StatusPageScopeSourceSlot` (plus the `StatusPageScopeOptions` types). The status-page builder reads its system, group and environment pickers from it, and `catalog-frontend` contributes the loader.
  - `automation-common` adds `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER`. The automation editor's `state` condition picker reads its entities from the resolver contributed under that name through `AutomationOptionsResolverSlot`, and `catalog-frontend` contributes it.
  - `ai-frontend` exports `loadSystemMemoryButton` (and `SystemMemoryButtonProps`). The "Assistant Memories" button now takes `systemId` / `systemName` instead of a catalog `System`, and `catalog-frontend` mounts it in its own `SystemMetaSlot`.
  - `catalog-frontend` now fills its own `CatalogSystemActionsSlot`, `CatalogSystemBulkActionsSlot` and `SystemMetaSlot` with auth's `ScopeToTeamAction`, `BulkScopeToTeamAction` and `ResourceManagedBy`.

  BREAKING CHANGES:

  - `@checkstack/auth-frontend` and `@checkstack/ai-frontend` no longer contribute to the catalog's system slots: the slot extension ids changed from `auth.catalog.*` / `ai.system-meta.memories` to `catalog.*`. Look the extensions up by the new ids; installs that load `catalog-frontend` need no change.
  - `@checkstack/ai-frontend`: the "Assistant Memories" button takes `systemId` / `systemName` instead of a catalog `System`. Pass the two fields.

  The status-page builder and the automation `state` condition picker show no catalog data unless a plugin contributes it through the new slot / resolver name (`catalog-frontend` does).

- fe5dedc: `ScopedResourcePicker` uses the prop names of the UI kit.

  BREAKING CHANGES:

  - `ScopedResourcePicker`: write `onValueChange` instead of `onChange`, `mode="multiple"` instead of `multiple`, `ariaLabel` instead of `aria-label` and `ariaDescribedBy` instead of `aria-describedby`.

- fe5dedc: Single serializable `Gate`, synthesized settings routes and typed route placement.

  BREAKING CHANGES:

  - `PluginRoute` loses `accessRule`, `manageCapability`, `nav` and `isVisible` and takes a required `gate` (`{ procedure }`, `{ signedIn }`, `{ anyRule }`, `{ managesAnyTeam }`, `{ inAnyTeam }`, `{ public }`, `{ all }`, `{ any }`). One evaluator (`evaluateGate`) guards the route, the sidebar entry, the settings landing and the command palette. Use `{ procedure: <write procedure> }` where you used `accessRule` + `manageCapability`.
  - `AccessApi.useRouteAccess` is replaced by `useGateAccess(gate)` and `useGatePrincipal()`. `SettingsGate`, `evaluateSettingsGate`, `SettingsPrincipal` and `describeWhoCanChangeRoute` are removed; section gates are `Gate`s and `describeWhoCanChange({ gate })` is the single text entry.
  - Settings pages produce their routes: hand-written `/settings/<page>` route specs are removed, `defineSettingsPage` takes `routes`, `section.route` and `subRoutes`, and plugins export `settingsRouteMap(page)`. `iconName` is renamed `icon`. The frontend registers `settings.pages: [{ descriptor, load, ... }]`.
  - `RouteSpec` requires `ia`; a listed placement requires `icon` (a Lucide icon name); `parentRoute` is a local route key (or a route object for another plugin); `mount` is typed from `RESERVED_MOUNTS`. The `nav-visibility` helpers and the `missing-ia`, `nav-without-listed` and `settings-group-mismatch` audit kinds are removed.
  - Tour anchors are built with `navAnchor(...)` (same strings); the unused `tourNodeAnchor`, `tourNavAnchor` and `tourSettingsAnchor` helpers of `@checkstack/tips-common` are removed.
  - `@checkstack/telemetry-common`: `canSeeSignalsExplorer` is replaced by the `SIGNALS_EXPLORER_GATE` gate.
  - `@checkstack/catalog-common`: a system tab's `emptyState.actionId` is replaced by `emptyState.action`, a typed extension reference.

  Route ids, paths and legacy redirects are unchanged; six settings pages gain a `:section` deep-link route.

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

- fe5dedc: Nothing about access changes any more without "Save changes" or a question that says who loses what.

  - Users and applications: roles are chosen in one dialog, "Edit roles". Making somebody an administrator asks first.
  - Teams: removing a member, a system or a role asks first and names the people who lose access, and whether you lose it yourself. The team page says "Other things this team can change" and "What members may create".
  - Roles: the editor shows permissions by area with the levels See, Edit, Manage and Administer. A role that allows nothing says so.
  - "Guest access" is now "Visitors": a list of choices and one "Save changes".
  - "MCP server" moved out of Sign-in to its own page "AI tools" (`/settings/ai-tools`). The old address redirects.
  - "Who can manage this" and "Owning team" are the names everywhere, and teams with access through a system are listed first.
  - API tokens and link requests use the shared list, with cards on a phone. Sessions say "Sign out", connected apps "Disconnect".

  BREAKING CHANGES:

  - `TeamAccessEditor` needs `subject`, the words for the thing its questions name. `inheritedFrom` replaces `inheritsAccessFrom`.
  - `ScopeToTeamAction`, `BulkScopeToTeamAction` and `ScopeToTeamDialog` need `noun`.
  - `ResourcePickerCombobox` takes `value` and `onValueChange`.

- fe5dedc: A server that is away no longer looks like "signed out", and the app recovers by itself.

  - While the session or the access rules cannot be loaded, the app keeps its loading frame. After five seconds it says "Checkstack cannot be reached. Trying again..." with "Try again now". It opens the page you were on as soon as the server is back. Only a real answer signs you out, and a read that is refused with a 401 makes the app check the session at once.
  - Failed reads follow one policy: a 4xx is final, a server fault is asked once more, no answer twice. A section that is taken away and put back while its data fails no longer repeats the request many times a second.
  - Pages that failed because the server was away load again on their own when it answers.
  - A page whose code could not be fetched says that the server is away and loads by itself when it is back.
  - The first request for the app's settings is repeated too, so a restart of the server no longer shows the setup screen for a wrong `BASE_URL`.
  - The sign-in, sign-up and password pages show plain sentences instead of raw error text.

  BREAKING CHANGES:

  - `useAccessFactQuery` returns `{ data, isLoading, failure }` instead of the full query result. Read `failure` where you read `error`.
  - `AuthApi.useSession` returns `failure` instead of `error`. Use `failure.error` and `failure.retry`.
  - `RuntimeConfigContextValue.error` is only set for a wrong `BASE_URL`. A server that does not answer is `failure`.

- fe5dedc: Detail pages show the status next to the name and the main button at the right: "Resolve" for an incident and "Complete" for a maintenance moved into the header. Pages of missing objects say what is missing and lead back to its list. The "New" button of the log, metric and trace streams, the assistant skills and the health checks is in the page header, and only in the empty state while the list is empty. Texts that send you to a settings page are links. `ResourceOwnerBadge` takes `empty`, the text to show when no team owns the object; the page of a secret says "No owning team" instead of nothing.

  BREAKING CHANGES:

  - `AccessRequestHint` was removed from `@checkstack/auth-frontend`. A closed page says itself which right opens it and whom to ask.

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

- fe5dedc: Frontend extension surface frozen for 1.0 (WP7 of the extensibility work).

  BREAKING CHANGES:

  - Slot ids follow ONE convention, `<pluginId>.<area>[.<name>]` (`core.<area>` for shell slots): the `plugin.` prefix is gone (`plugin.catalog.system-tabs` is `catalog.system-tabs`), camelCase ids are kebab-case (`dashboards.dataSource` is `dashboards.data-source`, `triage.wallLink.view` is `triage.wall-link.view`, `statuspage.widgetRenderer` is `statuspage.widget-renderer`, `voice.flowNodeEditor` is `voice.flow-node-editor`), the bare `dashboard` slot is `core.dashboard`, `core.home-section` is `core.home.section` and `forms.field-renderer` / `forms.options-resolver` are `core.forms.field-renderer` / `core.forms.options-resolver`. A plugin built against the old `*-common` carries the old id and must be rebuilt. Slot ids are not persisted in the database; the persisted dashboard widget ids (extension ids) are unchanged.
  - One ordering vocabulary: `order` (lower first, `SlotOrdering`). `priority` is renamed `order` in `DashboardSectionMetadata`, `TopBarActionsMetadata`, `SidebarTopBandMetadata`, `UserMenuItemsMetadata`, `AboutSectionsSlot` and `defineDashboardWidget`. `rank` is renamed `precedence` where it means override (`FieldRendererMetadata`, `defineFieldRenderer`).
  - `createSlot` defaults the metadata type to `SlotOrdering` instead of `undefined`; a filler may omit `metadata` whenever every field of the slot's metadata is optional, so adding an optional metadata field later is non-breaking. `SlotExtensionEntry.metadata` is `| undefined` for such slots.
  - The registry returns a slot's fillers in a deterministic order (`order`, then plugin id, then extension id) and the per-slot sort in `ExtensionSlot` is gone.
  - The registry rejects (throws) a duplicate plugin id (it used to warn and ignore), a duplicate `slot id + extension id`, a plugin installed at runtime whose extension ids, api refs, mention types or settings page ids are not prefixed with its plugin id, a plugin that provides a host-owned api (`core.logger`, `core.fetch`, `core.rpc`) or an api another plugin provides, and a runtime plugin whose routes sit under a reserved platform noun. `unregister` removes only the unregistering plugin's own extensions and its mention providers.
  - Eager `component` fillers render inside the per-plugin error boundary, like lazy ones.
  - `FrontendPlugin.apis` factories are resolved lazily and memoized (`createApiResolver`): `deps.get` works whichever plugin registered first and unrelated registrations no longer rebuild every API.
  - `RESERVED_MOUNTS` (a table naming first-party plugin ids) is replaced by `RESERVED_MOUNT_NOUNS` (the nouns only) plus `isReservedMountPath`; `MountOf<P>` is `/<P>` or a reserved noun. Only plugins bundled with the host may mount under a noun, enforced by the registry.
  - The `tour` field of `createFrontendPlugin` and `TOUR_CHAPTERS_SLOT_ID` / `PluginTour` are removed: list `defineTourChapters({ scope, contribution, stepDone })` (from `@checkstack/tips-common`) in `extensions`. `createFrontendPlugin` is the identity function.
  - `UserMenuItemsContext` is `{ userId }`: the raw `accessRules` list and `hasCredentialAccount` are removed (gate with `reads` or `accessApi.useGateAccess`).
  - `AppBannerSlot` (`core.shell.banner`) is added; the app shell no longer imports `@checkstack/announcement-frontend` (the announcement plugin fills the slot, and no longer re-exports `AnnouncementBanner`).
  - `TopBarScopeMetadata.kind` is an open `string`; `PaletteSlotResult` takes `Text` labels and an `IconName`; `MentionProvider.displayName` is `Text`.
  - The frontend loader takes the `default` export of a plugin module (or its single named plugin export) and fails on an ambiguous module instead of picking the first export; remote plugins load in parallel and register in a stable order; a remote that reuses a bundled plugin id is rejected loudly.
  - A slot context may not declare `key` or `ref` (compile error in `createSlot`).

- fe5dedc: Slot contracts are frozen for 1.0: slots live in the owning `*-common` package, ordering has one vocabulary, authoring helpers mint ids one way, and options resolvers return pages.

  BREAKING CHANGES:

  - `HealthCheckDiagramSlot`, `HealthCheckDiagramSlotContext`, `TypedAggregatedBucket`, `createDiagramExtensionFactory` and `diagramMatchesStrategy` moved from `@checkstack/healthcheck-frontend` to `@checkstack/healthcheck-common` (no re-export).
  - `SubjectKindSlot`, `SubjectKindMetadata`, `SubjectKindRenderer`, `FollowDetailsSlot`, `followDetails`, `FollowDetailsMetadata` and `FollowDetailsComponent` moved from `@checkstack/notification-frontend` to `@checkstack/notification-common`. `SubjectKindRenderer.label` is `Text`, its `icon` is a component taking `className`.
  - `TeamDetailSectionsSlot`, `TeamDetailSectionContext`, `SignInMethodSlot` and `SignInMethodContext` moved from `@checkstack/auth-frontend` to `@checkstack/auth-common`.
  - Ordering: `priority` is `order` (lower first) in every slot metadata type (`SlotOrdering`); `rank` is `precedence` (higher wins) in `ResultViewerSlot` metadata; `SystemActionMetadata.priority` is split into `order` (menu position) and `precedence` (primary candidate, higher wins). Every metadata type now extends `SlotOrdering`.
  - `defineStatusWidgetRenderer`, `defineStatusWidgetEditorPart`, `defineDashboardDataSource`, `defineDashboardVisualization`, `defineProblemEvidenceRenderer` and `defineFlowNodeEditor` take `scope: extensionScope(pluginMetadata)` (a local id; the scope prefixes it with the plugin id) instead of `pluginMetadata` / a full id / positional arguments. `defineProblemEvidenceRenderer({ scope, kind, component })` mints `<pluginId>.problem-evidence.<kindId>` (it was `problems.evidence.<kindId>`).
  - `StatusWidgetManageLink.label` and `DashboardVisualizationMetadata.newPanelTitle` are `Text`.
  - Options resolvers return `OptionsPage` (`{ items, nextCursor?, truncated? }`) and receive `query`, `cursor`, `limit` and `signal`; the `@checkstack/ui` `OptionsResolver` takes an optional request and may return an array or a page. Pickers search on the server for a partial list and offer "Load more".

### Minor Changes

- fe5dedc: Roles hold capabilities. A role is a base preset (none, viewer, responder, editor) plus added and removed capabilities plus optional raw extra rules; its effective rules are computed from the in-code capability registry and cached on the shared auth cache. The Viewer, Responder, Editor and Admin presets are built in, read-only and computed live. New users, admin-created users and first-time external logins get Viewer (`DEFAULT_ROLE_ID`); the pre-1.0 `users` role is gone.

  Migration `0017_access_model_capabilities` renames the merged access-rule ids in role grants and the disabled-default markers (`auth.users.create.manage` to `auth.users.manage`, `auth.roles.{create,update,delete}.manage` to `auth.roles.manage`, `ai.skill-create.manage` to `ai.skill.manage`, `triage.acknowledgement.manage` to `triage.issues.operate`, `dependency.map.read` to `dependency.dependency.read`, `secrets.secret.use.manage` to `secrets.secret-reference.operate`, `notification.notification.send.manage` to `notification.notification.operate`). A one-time boot conversion (advisory lock plus a durable marker) then expresses every role as capabilities plus leftover rules without changing what it grants, replaces an uncustomized `users` role by Viewer (a customized one is kept as the custom role "Users"), and converts the Anonymous role exactly.

  New API (additive): `getCapabilities`, `previewRoleChange`, `createCustomRole`, `updateCustomRole`, `getReplacedRoles`; `getRoles` also returns `kind`, `basePreset`, `capabilities` and `extraRules`. `createRole` and `updateRole` are deprecated and keep working. New AI tool `auth.proposeRole` with "Designing roles" guidance. `@checkstack/auth-common` exports the role model (`resolveRoleCapabilities`, `validateRoleDraft`, `diffRoleAccess`, `holdsCapability`), the role id constants and `GUEST_ACCESS_PRESETS`. Role changes are checked against what the caller holds, a role you hold cannot be changed, and the last administrator cannot be demoted. The Roles page shows presets as built in and read-only.

- fe5dedc: Capabilities for the platform plugins (access redesign, wave 2).

  - New capabilities for auth ("View users", "Invite and manage users", "View roles", "Manage roles", "View teams", "Manage teams", "Manage sign-in settings", "Manage applications and API keys"), AI ("Use the AI assistant", "Manage AI memory", "Manage AI skills", "Manage AI settings"), queue, cache, plugin manager, API docs and usage reporting. Backends register them with `env.registerCapabilities`.
  - AI: using the assistant is a `view` capability, so every Viewer can chat; `ai.chat.read`, `ai.skill.read` and `ai.memory.read` are now granted to signed-in users by default (the assistant can only use tools the person's own access allows). Saving memories and managing skills are `edit`.
  - OAuth scope bundle `checkstack:write` now also expands to every `*.operate` rule, and narrowing honours level implication, so a token for a principal holding only `manage` still carries the implied `operate` and `read` rules.
  - Frontend: a `parentScope` bulk read keyed by parent id (`recordKey`) is gated on the own rule held globally or a team grant on a parent object (new `recordScoped` gate kind), so `useGatedQuery` no longer fires a call the server answers with FORBIDDEN. The new `auth.myAccessibleTypes` (`{ action?, objectGrantsOnly? }`) answers that gate; `auth.myManageableTypes` is unchanged.
  - Users tab: assigning roles is gated on `auth.users.manage` (the rule `updateUserRoles` enforces), not `auth.roles.manage`.

  BREAKING CHANGES:

  - `auth.users.create.manage` is removed. Use `auth.users.manage` (also covers deleting users, assigning roles and sessions).
  - `auth.roles.create.manage`, `auth.roles.update.manage` and `auth.roles.delete.manage` are removed. Use `auth.roles.manage`, which now means "create, update and delete roles" (it previously described role assignment but guarded nothing). `authAccess.users.create` and `authAccess.roles.create/update/delete` are removed from `@checkstack/auth-common`.
  - `ai.skill-create.manage` is removed. Use `ai.skill.manage` (create, edit and delete skills). `aiAccess.skillCreate` and the unused `aiAccess.mcpManage` are removed from `@checkstack/ai-common`.
  - The unregistered, deprecated `cacheMemoryAccess`, `cacheRedisAccess`, `queueBullmqAccess` and `queueMemoryAccess` exports are removed; those packages now export only their plugin id.

- fe5dedc: Roles and access insight UI: a capability-matrix role editor with a diff review before saving, a Guest access page (presets, guest-safe matrix, preview as guest), a per-user access summary on the Users tab, an Access checker page, and an exported `ExplainAccessLink` / `ExplainAccessDialog` for "Why can't I?" links. New users start with Viewer. Adds the `guests` and `checker` settings sections.
- fe5dedc: The Access checker gives advice that fits who is asked about. Guests cannot hold roles, so for a guest it says to turn the capability on under Guest access (naming the guest goal that includes it) or that it is not guest-safe; roles are told to add the capability to themselves; users and applications are told to give a role that includes it, naming the preset at its level. Summaries use capability names ("Guest access does not include View incidents") instead of raw rule ids; the ids move to an additive `advanced` field on sources, blockers and options, shown under Advanced.
- fe5dedc: Real names instead of raw plugin ids in the access UI. A plugin's display name is now declared once as `title` on its metadata (`definePluginMetadata`) and flows through `defineCapabilities` (`CapabilityDefinition.pluginTitle`), `auth.getCapabilities` group titles, the Guest access page, the Access checker and AI output, so group headings read "Health checks" and "GitOps" instead of "Healthcheck" and "Gitops". Resource types get a `label` / `labelPlural` on their access rule pair (`accessPair(..., { label })`), served by `auth.getResourceKinds` (`labelPlural` is new and additive), so the team page lists "Health checks" instead of "Healthcheck (healthcheck)". `bun run check:capabilities` reports a plugin with capabilities but no title. The frontend keeps no label map.
- fe5dedc: Deleting an object no longer leaves team grants behind. A procedure declares `deletes: { resourceType, idParam | resultsKey }` in its contract metadata and `autoAuthMiddleware` releases the grants after the handler succeeds, for every caller (users, applications, other plugins) and for bulk deletes (only ids reported `deleted` or `notFound`). It is declared on the delete procedures of every team-scoped type (systems, groups, environments, incidents, maintenances, health checks, SLOs, dependencies, dashboards, status pages, automations, telemetry sources, trace/log/metric streams, secrets); a conformance test fails when one is forgotten. `AuthService.deleteObjectRelations` is added to the S2S auth interface (mocked in test utils, a no-op in the dev auth fake).

  The auth plugin also sweeps orphan grants at boot and every six hours under an advisory lock: only object types with a registered resolver are examined, only ids the owning plugin did not return are deleted, a resolver that is missing or throws never deletes anything, type-level grants and tuples younger than ten minutes are kept, and a second run finds nothing. Telemetry sources now register a resource resolver. `auth.resolveResourceNames` returns the unknown ids in an additive optional `missing` list, and the team page and the user access sheet show such a grant as "Deleted incident" (type-aware) with a remove button instead of a raw id.

- fe5dedc: The four preset role descriptions now match what each preset includes (Viewer no longer claims to see everything: it cannot see users, roles, teams or platform settings), pinned against the real capability registry by a test. The Guest access page no longer promises that published status pages and wall screens work whatever you choose: they open for guests only while their capability is on, so "No guest access" really means none, and the copy says which goals include them.
- fe5dedc: The Teams list has a sortable Systems column: `auth.getTeams` returns an additive `systemCount` (systems the team looks after), computed for the whole list in one grouped query. The user access sheet says "Not in any team" (and "No roles") instead of an empty heading. The system header, rail, preview drawer and Systems table now say "Looked after by Test (Editor)" with the team's real role and use "Owned by" only for a team that holds the Owner role (`ownershipPhrase`); the owner badge on groups, environments and secrets follows the same wording.
- fe5dedc: Add `auth.myAccessibleTypes` (`{ action?: "read" | "manage", objectGrantsOnly?: boolean }`): the resource types the caller holds team grants on at a level, used by the `recordScoped` surface gate. `auth.myManageableTypes` keeps its v1 shape (no input). API snapshots for auth, dashboards and triage are regenerated.
- fe5dedc: Teams own systems and attached things follow. The relation store evaluates four team roles (viewer, responder, editor, owner) and honours registered inheritance edges everywhere access is decided: `check`, `listAccessibleObjectIds`, `listObjectsForTeams` (new optional `inheritedAction`), `hasAnyTypeGrant`, `myAccessibleTypes`, `myManageableTypes`, `listMyAccessibleResources`, `canCreate` (new optional `parentAction`) and the anonymous private-id set. Everything is computed set-based on read from the shared database with no pod-local cache; the per-type private-id cache is invalidated when a contributor reports a link change or a system's privacy changes. A private system makes what is attached only to private systems private. Sharing (`writeRelation`, `removeRelation`, `setObjectPublic`) now needs the Owner role (or the global manage rule), and making a team owner demotes the previous owner to editor. Creating a child of an inheriting type no longer requires an owning team.

  New API (additive): `explainAccess`, a read tool that explains why a user, application, guest, role or team can or cannot do something (capability, procedure or object action), with sources, blockers and the cheapest fix, plus the "Explaining and changing who can do what" AI guidance. `writeRelation` takes `responder`; relation outputs may return `responder`; `check`, `listAccessibleObjectIds`, `listMyAccessibleResources`, `hasAnyTypeGrant` and `myAccessibleTypes` accept `operate`. The Team access editors treat only Editor and Owner as able to manage.

- fe5dedc: API applications can be in a team, as the documentation always said. Open the team under **Settings > Organization > Teams and access > Teams** and choose one under **Applications**. The application, and automations that run as it, then have the team's access, on private systems too. New procedures: `addApplicationToTeam` and `removeApplicationFromTeam`; `getTeam` also returns `applications`.

  Only somebody who is in every team of an application (or an administrator) can change it, replace its secret or let an automation run as it. Creating an application now needs every permission of the default Applications role.

  BREAKING CHANGES:

  - `isApplicationBindable` also needs `appTeamIds` and `callerTeamIds`. Pass the `teamIds` of the application and of the caller.

- fe5dedc: Deleting an application lists what runs as it first (`auth.getApplicationUsage`,
  and `applicationUsageExtensionPoint` for plugins). An automation with an outcome
  trigger whose service account was deleted records a failed run instead of doing
  nothing.
- fe5dedc: Administrators can disable and enable user accounts. A disabled account cannot
  sign in by any method, and its sessions, API tokens and connected AI tools stop
  working at once. They can also see and revoke another user's API tokens. Both
  are recorded in the identity audit log. `getUsers` leaves disabled accounts out
  unless `includeDisabled` is set.
- fe5dedc: Sign-ins are never linked to an existing user by email. An LDAP, SAML or GitHub identity that is not connected yet but whose email belongs to an existing user creates an admin-approved link request (Settings > Organization > Teams and access > Link requests); users connect further sign-in methods themselves under Settings > Profile > Sign-in methods (OAuth via `linkSocial`, SAML via RelayState, LDAP via the connect form). Users an admin created who never signed in are connected on their first sign-in. Email addresses become verified when the identity provider asserts the stored address (never for `@ldap.local` placeholders), and admins can mark them verified (single and bulk). Approvals, denials, connects and verifications are recorded in an identity audit log. Disabling a sign-in strategy is refused when no administrator could sign in afterwards, and `bun run auth:break-glass` re-enables password login or approves a link request from the command line.

  BREAKING CHANGES:

  - `linkExistingAccountsByEmail` is removed from the LDAP (config v5) and SAML (config v4) strategy configs; stored configs are migrated and the field dropped.
  - `upsertExternalUser` no longer accepts `linkExistingAccountsByEmail` and fails with `FORBIDDEN` when it creates a link request. Pass `linkIntent` from a Connect and `emailIsPlaceholder` for a synthesized email; the output adds `linked`.
  - GitHub (better-auth) no longer links an OAuth account to an existing user implicitly.
  - `getEnabledStrategies` returns the new required field `supportsConnect`; `getUsers` returns `emailVerified` and `invitedPending`; `getCurrentUserProfile` returns `emailVerified` and `emailIsPlaceholder`.
  - `updateStrategy` fails with `PRECONDITION_FAILED` when disabling a strategy would lock every administrator out.
  - `AuthStrategy` gains an optional `supportsLinkIntent`.
  - `@checkstack/auth-ldap-backend` exports `ldapConfigV5` and `ldapStrategy` instead of `ldapConfigV4`; `@checkstack/auth-saml-backend` exports `samlConfigV4` and `samlStrategy` instead of `samlConfigV3`.

- fe5dedc: The role editor is now a full page instead of a dialog. **New role** opens `/settings/access/role/new`, **Duplicate** opens it with a copy (`?from=<role id>`) and **Edit** opens `/settings/access/role/<role id>`, each gated by the procedure its save calls (`createCustomRole` / `updateCustomRole`). The page groups the editor into Basics, Starting point (with a preview of what the chosen preset is for and how many capabilities it includes), Capabilities (searchable matrix) and Extra access rules (collapsed unless the role has some), with a sticky save bar that summarizes the role, jumps to a missing name and still opens the diff review before anything is saved. Cancel and leaving with unsaved changes ask first, Ctrl or Cmd + S saves, and a saved role returns to the roles list. Opening a built-in preset offers to duplicate it, the Anonymous role points to Guest access, and an unknown role says so instead of showing an empty form.

  `@checkstack/auth-common`: `accessSettingsPage` declares the `roleCreate` and `roleEdit` sub-routes.

  `@checkstack/ai-backend`: the docs index reflects the updated "Teams and access" page (custom role editor).

  Internal changes: `RoleDialog` (and `RoleDialogMode` / `RoleDialogProps`) is removed from `@checkstack/auth-frontend`, and `RolesTab` no longer takes `accessRulesList`; the editor page loads the access rules itself.

- fe5dedc: Add `auth.pickResources`, the caller-scoped search behind every resource picker: resources of one type the caller may `read` or `manage` (global rule or team grant), searched by name a page at a time, plus the state of the ids already selected (a selection the caller can no longer see is reported as not accessible instead of disappearing). auth-frontend renders every `field.resource(...)` field with it, and contributes the users options list.

  BREAKING CHANGES:

  - `AUTH_USER_OPTIONS_RESOLVER` is now a `defineOptionsResolver` reference (id `auth.users`). Reference it in a schema as `"x-options-resolver": AUTH_USER_OPTIONS_RESOLVER.id` or `field.options(AUTH_USER_OPTIONS_RESOLVER)`.

- fe5dedc: Caller-scoped resource pickers for every editor.

  - `auth.pickResources` takes `excludeIds`: ids the form rules out (the edited object, what it already links) are never offered, and are left out on the server before paging so a page is never short.
  - New `ScopedResourcePicker`, `usePickResourcesSource` and `useResourceNames` in `@checkstack/auth-frontend`: the shared `ResourcePicker` over `auth.pickResources` (read or manage), and name resolution for ids a page already holds without loading every resource.
  - The Teams grant picker is now the shared `ResourcePicker` UI over the grant searches.
  - The role editor, its review dialog, team access, team grants, team and application dialogs show validation and save errors inline instead of in toasts.

- fe5dedc: The MCP server settings are rendered by `SettingsForm` from the `mcpOAuthSettings` schema: sections for the server, client registration and tokens, labelled write-tool policies, and duration inputs for the token lifetimes and the registration rate-limit window. Stored values are unchanged. The MCP section deep links now point at `allowDynamicClientRegistration` and `writeTools`.
- fe5dedc: Add shared form primitives to `@checkstack/ui`: `NumberInput` (a text input with numeric keyboard that commits on blur or Enter, with bounds, integer mode and a unit suffix) and `FormRow` / `FieldGroup` (a labelled row with hint and inline error, and a titled group).

  The dashboards panel editor and the built-in visualization option editors use these primitives instead of their private `Field`, `NumberField` and `OptionGroup` helpers; number options no longer accept a time-like value through a raw number input.

- fe5dedc: Export the procedures shared components read, for a slot filler's `reads` / `optionalReads`: `resourceManagedByReads`, `teamOwnershipPickerReads`, `resourceNamesReads` (auth-frontend), `systemBadgeDataReads` (dashboard-frontend) and `tipReads` (tips-frontend). auth-common exports `ACCESS_FACT_PROCEDURES`, the reads the access machinery makes ungated. A guest is refused every signed-in-only procedure, and a procedure without an access rule no longer makes the access check throw.
- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Let the owner of an existing account approve a link request themselves with a code.

  When a new LDAP, SAML or GitHub sign-in matches an existing user's email, the "Waiting for approval" page offers "Send me a code". It does so only if that account has a confirmed channel: a verified email that is not a placeholder, or a linked chat account. The code is never sent to an address the identity provider asserted.

  Entering the code in the same browser:

  - connects the sign-in;
  - signs the user in;
  - marks the request approved by `owner`;
  - writes a `link-request-approved-by-owner` identity audit event.

  The browser is identified by the HttpOnly `checkstack_link_flow` cookie, which lasts 30 minutes. Codes come from the platform verification service (purpose `auth.link-identity`): they last 10 minutes and get the service's attempt lock and request limits.

  Every code message offers "This wasn't me" (`/auth/link-requests/:requestId/not-me`). It denies the request, voids the code and records a `link-request-reported-not-me` audit event. Without a confirmed channel, the request waits for an administrator as before.

  Also added:

  - Anonymous procedures `getPendingLinkByCode`, `sendLinkCode` and `confirmLinkCode`, identified only by the flow cookie.
  - `getMyLinkRequest` and `reportLinkRequestNotMe`, open only to the user the request targets.
  - Table `auth_account_link_flows`, which stores only hashed tokens.
  - Extension point `linkCodeChannelExtensionPoint` in `@checkstack/auth-backend`, through which notification channels are contributed.
  - `linkPendingResponse`, for auth strategies.

  BREAKING CHANGES:

  - `upsertExternalUser` (service) now returns a union on `outcome`:
    - `{ outcome: "signed-in", userId, created, linked }`, or
    - `{ outcome: "link-pending", linkFlowToken }`.
  - A pending link request no longer throws `FORBIDDEN`. Answer it with `linkPendingResponse({ linkFlowToken, baseUrl })` from `@checkstack/auth-backend`, and do not create a session.
  - A denied request still fails with `FORBIDDEN`.

- fe5dedc: MCP write tools are chosen per connection. The admin `writeTools` setting of `ai.mcp-oauth` is now a CEILING (the most any connection may change); on the OAuth consent screen the user picks the level for that one connection, from the levels at or below the ceiling, defaulting to `none` (read-only). The choice is stored with the grant as a write-level scope (`checkstack:write:none`, `checkstack:write:safe`, or `checkstack:write`) and enforced by the MCP server as `min(choice, ceiling)` on tool listing and tool calls. A token issued before this change carries no level scope, reads as `all`, and keeps its previous, ceiling-capped level. `getMcpConnectionInfo` now also returns `writeToolsCeiling`.
- fe5dedc: Personal and organization settings pages for auth, secrets and appearance.

  - Auth: Profile and API tokens (Personal), Teams and access (Teams, Users, Roles, API keys tabs) and Sign-in (strategies, registration, MCP server) (Organization). `/auth/settings?tab=*` redirects to the matching section via `authLegacyRedirects`.
  - Secrets: one list with used-by chips, owner team, rotation status with a due filter (`?filter=`), a used-by filter (`?usedBy=`), mark rotated, rotation policy, and delete that lists the references and asks before force-deleting a secret still in use.
  - Appearance (`/settings/appearance`): theme, density and motion; the tips plugin contributes "Show tips again".

  Upgrade notes (not a breaking change to any package API):

  - `AuthSettingsPage` and `TeamsPage` were replaced by `AccessSettingsPage` and `SignInSettingsPage`; the theme and tips user-menu toggle items were removed in favour of the Appearance page.

- fe5dedc: Porcelain app shell: the classic header and sidebar are replaced in place.

  BREAKING CHANGES:

  - `NavbarLeftSlot`, `NavbarCenterSlot` and `NavbarRightSlot` are removed from `@checkstack/frontend-api`. Mount headless components (synchronizers, guards, registrars) on the new `ShellHeadlessSlot`, the search trigger on `TopBarSearchSlot` and top bar controls on `TopBarActionsSlot` (`metadata: { position: "notifications" | "account", priority? }`).

  Other changes:

  - The account menu no longer holds the theme, reduce motion and density toggles; they moved to the new Settings > Personal > Appearance page (`/settings/appearance`, `themeRoutes` in `theme-common`). Signed-out visitors keep the theme / reduce motion toggles in the top bar. Account menu priorities are now Profile 10, Notification preferences 20, Appearance 30, Help 40 (now with the Documentation link), About 50, Sign out 100; "Logout" is renamed "Sign out".
  - Incident and maintenance detail links carry the originating system as `?fromSystem=<id>` instead of `?from=<id>` (`from` belongs to the global time range). Old `?from=<id>` links are still read (`readFromSystemParam` / `FROM_SYSTEM_PARAM` in `catalog-common`).

  New:

  - Shell slots in `frontend-api`: `ShellHeadlessSlot`, `TopBarSearchSlot`, `TopBarScopeSlot`, `TopBarActionsSlot`, `ShellRightPanelSlot`, `SidebarTopBandSlot`, `IaBadgeSlot`, `NavItemDecoratorSlot`, `BreadcrumbActionsSlot`, `IaLandingStatSlot`.
  - Route options `scope` (`{ environment?, time? }`), `kiosk` and `recent` (starrable / recorded in Recent).
  - `useGlobalScope()` / `useGlobalScopeDefaults()` / `useReportDefaultEnvironment()`: environment and time range in the URL (`env`, `from`, `to`, `refresh`), sticky across navigation, with pause (signal-driven invalidations are buffered while paused). The time-range grammar (`TimeRangeSchema`, `resolveTimeRange`, presets, refresh intervals) moved to `@checkstack/common`; `dashboards-common` re-exports it.
  - `usePageContext()`, `useBreadcrumbLabel()`, `useDeclarePageSubjects()`, `useCrossAreaLink()` and `readNavigationOrigin()` for IA breadcrumbs and "Back to" links; `useKioskMode()` / `KIOSK_PARAM` for wall mode.
  - Shell: Starred / Recent band, six IA level-1 entries with an 88px labelled rail (icon above label, flyouts, `[` to toggle), top bar with search, freshness marker, environment picker (contributed by catalog), time range, Assistant panel toggle (`mod+J`), notifications and account menu; IA breadcrumbs; `/monitors`, `/explore` and `/settings` landing pages; `?kiosk` wall mode on Home and dashboards (forced dark theme via the new `ThemeProvider forcedTheme` prop, not persisted; clock; Esc exits; idle cursor hides).
  - `signal-frontend`: `useSignalActivity()` (throttled time of the newest signal).
  - `command-frontend`: the palette indexes every page the user can open (listed IA pages, param-less child pages, sections as `?tab=`) with their keywords; the exported `GlobalShortcuts` now navigates in-app instead of reloading.
  - `ai-frontend`: an Assistant right-hand panel (placeholder that opens the full assistant).
  - Catalog system, incident, maintenance and dashboard pages set their breadcrumb label and opt in to Starred / Recent.

- fe5dedc: Information architecture as data: flat-noun URLs, IA placement on every route,
  and permanent client-side redirects from the old URLs.

  - `createRoutes(pluginId, routes, { mount })` accepts `RouteSpec` entries
    (`{ path, ia, legacy }`). Every `RouteDefinition` now carries `fullPath`
    (the mounted path), `ia` and `legacy`; `resolveRoute` returns `fullPath`.
    New `mergeRoutes`, `IaNodes`, `IA_LEVEL1`, `IA_SETTINGS`,
    `IA_SETTINGS_SECTIONS` and `RESERVED_MOUNTS` in `@checkstack/common`.
  - The plugin registry builds the IA tree, throws a `RouteConflictError` on
    duplicate paths or shadowing legacy paths, and registers a `replace`
    redirect (query and hash preserved) for every legacy path and every
    `FrontendPlugin.redirects` entry.
  - The sidebar groups entries by IA node (Systems, Monitors, Incidents,
    Explore, Automations, Settings: Personal / Organization / Platform) and
    highlights the nearest listed IA ancestor of the current page.
  - New `bun run check:ia` audit (also in CI) and `.claude/rules/ia-placement.md`.
  - Read-only users can open the health-check index (`/health-checks`).
  - Stream plugins and the notification OAuth callback resolve their URLs from
    route definitions instead of hard-coded paths.

  BREAKING CHANGES:

  - Most app URLs moved. Examples: `/catalog/` -> `/systems`,
    `/catalog/system/:id` -> `/systems/:id`, `/healthcheck/config` ->
    `/health-checks`, `/incident/` -> `/incidents`, `/slo/` -> `/slos`,
    `/automation/` -> `/automations`, `/ai/chat` -> `/assistant`,
    `/auth/settings` -> `/settings/access`, `/notification/settings` ->
    `/settings/notifications`, `/logstream/` -> `/signals/logs/streams`, and
    every admin page under `/settings/<page>`. Old URLs redirect, but code that
    compares `location.pathname` against hard-coded old paths must switch to
    `resolveRoute`.
  - `NavEntry` lost `group`, `label` and `order`; placement comes from
    `RouteSpec.ia`. `NAV_GROUP_ORDER` and `NAV_GROUPS_COLLAPSED_BY_DEFAULT` were
    removed and `NavGroups` is deprecated. A built plugin that still sets
    `nav.group` is mapped to an IA node at runtime with a warning.
  - `PluginRoute.title` and `PluginRoute.standalone` are deprecated (use
    `ia.label` and `chrome: "none"`).
  - `createRoutes` throws when a plugin mounts outside its default
    `/<pluginId>` or a reserved noun listed for it.
  - `@checkstack/queue-common`: `queueRoutes.routes.config` is removed. The queue
    page is `queueRoutes.routes.settings` / `settingsSection`
    (`/settings/queue-and-cache`, `/settings/queue-and-cache/:section`); the old
    `/infrastructure/config?tab=*` URLs redirect.
  - `about-frontend` and `api-docs-frontend` routes moved to
    `@checkstack/about-common` / `@checkstack/api-docs-common` (the frontend
    re-exports are deprecated).
  - The plugin scaffold template places new plugins under Settings: Platform.

  See the "Migrating a plugin to IA routes" developer guide page.

- fe5dedc: Sentence-case the remaining Title Case UI labels (dialog titles, buttons, form labels, card titles, assertion operators, command palette titles, notification action labels, health-check strategy names for log, metric and trace streams) and update the docs, e2e specs and unit tests that match on them. The Satellites settings section is titled "Satellites" instead of "Fleet". Check-location wording is consistent ("location", not "vantage point"). The status-model docs list the values that stay neutral (plugin runtime and core, queue pending, audit moderate and low, announcement scheduled and expired, info and monitoring). The leftover grey-stripe comments are removed.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `neutralToneStyle` (it was unused and carried the grey `bg-border` accent stripe class). The health-check strategy display names are now "Log stream", "Metric stream" and "Trace stream".

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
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

- fe5dedc: Admin screens say what things are, not how they are stored.

  - The Plugins and About pages list features by their readable title, with package names and versions behind a disclosure. A new test fails if a package name or "monorepo" shows outside it.
  - Secret detail validates the name before any request and shows "not found" for an invalid one. Secrets, backend setup and the phone layout use plain words.
  - The offline bundle dedupes artifacts, shows the owning feature, a readable size and a title for every row.
  - MCP settings, sessions, users, roles, teams, applications and sign-in copy are plain language. The sessions list is capped, people cannot be given the Applications role, and AI agent setup explains itself when MCP is off.
  - GitOps provenance shows entity titles and kinds (new nullable `entityTitle` column, backfilled on the next sync) and plain deletion-policy labels.
  - The command palette uses each page's own icon, hides repeated context and hides keyboard hints on touch screens.
  - Password fields get a show/hide toggle. Appearance motion and settings section links behave consistently.

- fe5dedc: Systems pages final QA pass. On a phone the Systems table becomes one card per system (status, name, groups, team, signals, follow and preview). The Configure list leads its Health column with the resolved status word, and the Systems table no longer repeats the status among its signals (`SystemStateBadgesSlot` gains an optional `statusShown` context flag). Hub cards use readable names, "View all" and "30d". Check rows say "Last run ... ago" and show their figures on a phone. The Backstage import banner names the imported entity. Maintenance rows show the start time once, and "Schedule maintenance" sits on the heading row. On-call and maintenance times use the viewer's own clock style, so one page no longer mixes 12-hour and 24-hour times. The team access add button matches the select height, group order arrows are larger tap targets on a phone, "Platform user" is "User", and status page components read "published" or "draft".
- fe5dedc: Empty states: the API tokens, wall links and status pages lists carry their create action and an icon inside the empty state, and list pages that showed a bare line of text now use the shared empty state.
- fe5dedc: Empty-state polish: the SLO and health check intro tips no longer repeat the empty state, Groups and Health checks use their sidebar icons, "New token" and "New wall link" get a plus icon, tip lightbulbs show a tooltip, integration cards no longer clip their description, and copy no longer uses hyphens as dashes.
- fe5dedc: Final pre-1.0 UI QA sweep. Dialog footers use the shared `DialogCancel`; the health check and satellite lists keep one visible action and move the rest into a row menu; percentage charts are capped at 100; detail pages that cannot find their record name what is missing; the system health status-page widget now publishes its public system labels (`defineWidgetType` accepts and forwards `publicSystemLabels`).

  Shared components: one clock convention everywhere (a 12-hour clock has no leading zero and a screen never mixes 12h and 24h; new `formatClockTime` and `formatWeekdayDateTime`), a date-only mode for `DateTimePicker`, `AccessDenied` with a clearer title and a way back to Home, a single-item breadcrumb trail is hidden, the save bar of a settings page built on the create kit reads "No changes" until something changes, the connector enable switch sits on the right, key-value rows stack on phones, sheet close buttons show a focus ring only on keyboard focus, and the Explore and Monitors hubs describe each card. `SettingsForm` no longer claims a never-saved secret is stored (new optional `storedSecretFields`).

  `SettingsForm` shows a secret as stored only when it is listed in the new `storedSecretFields` prop; callers that relied on every secret reading as stored must pass the stored keys.

- fe5dedc: An optional secret that was never saved no longer reads as "stored" on an edit page. Each read view now lists the secret fields that really hold a value, and only those are kept when a secret input is left blank. `@checkstack/backend-api` exports `storedSecretFieldsOf`.

  Contract additions: `storedSecretFields` is a new field on the integration connection view, on `getDeliveryStrategies`, on `getStrategies` (sign-in methods) and on the storage adapter info; `storedAddressSecretFields` is new and required on a team channel.

- fe5dedc: The wall tile of a system in maintenance reads "In maintenance (1h left)": the triage timeline carries the end of the running window (`maintenanceEndsAt`) and the wall tile exposes it. Task actions read "View maintenance". Adds `AccessRequestHint` and `whoToAsk` to `@checkstack/auth-frontend` so a denied page can name the team managers or the administrator who can grant access.
- fe5dedc: A new installation starts with registration off: only administrators create accounts until one turns it on under Settings > Organization > Sign-in > Registration. This also covers the first sign-in through GitHub, LDAP or SAML, and the setup page of such a method says so.

  An installation that already has users and never saved the setting keeps it on. The first start stores that, so an upgrade changes nothing.

  BREAKING CHANGES:

  - The default of `registrationSettings` is `{ allowRegistration: false }`. Automated setups of a new installation that rely on open sign-up call `auth.setRegistrationStatus` first.

- fe5dedc: Plugin-defined ids are shown by their display names everywhere. New display-name namespaces: `plugin` (pluginmanager-frontend, backed by the new `pluginmanager.getPluginTitles` procedure), `automationTrigger`, `automationAction` and `artifactType` (automation-frontend), `notificationStrategy` (notification-frontend), `resourceType`, `accessRule` and `authProvider` (auth-frontend).

  Raw ids no longer appear in automation run details, the trigger and template owner badges, the role editor, linked-account requests, team resource grants and coverage, resource pickers, delivery attempts, log pattern chips, storage backend labels, dashboard "not installed" messages, satellite readiness and the cache runtime panel. Home sections require a title. The `checkstack/no-raw-id-display` lint rule now flags `IdText` used as a definition label and names guessed from ids, `renderProblemEvidence` fails when a renderer prints a plugin-defined id, and the E2E id-leak scanner flags `<pluginId>.<slug>` text.

- fe5dedc: People who may respond to a team's systems now find those systems when they report an incident. The form offered only systems they could manage, although saving accepts both.

  `auth.pickResources` and `ScopedResourcePicker` accept `action: "operate"`.

- fe5dedc: Settings pages follow the Porcelain pattern and sentence case. Plugin events and the provider connections page sit in a settings section with their own description; the connections page drops its back link (the breadcrumb names the provider) and has a single primary action. Labels and dialog titles are now sentence case ("New announcement", "Create satellite", "Save configuration", "Webex connections", "Cache usage", "Orphaned entities", the auth settings tabs and dialogs). Code that matches on the old text must change: e2e specs and the user guide were updated.

  Upgrade notes (not a breaking change to any package API):

  - Display text only: labels, dialog titles and tab names are sentence case now ("New announcement", "Create satellite", "Save configuration", "Webex connections", "Cache usage", "Orphaned entities", the auth settings tabs and dialogs). Anything that matches on the old text (e2e specs, scripted UI tests) must use the new text; ids, routes and stored values are unchanged.

- fe5dedc: The remaining fixed-id settings pairs move to `defineSettings`: notification retention, platform registration, MCP OAuth, the health-check notification defaults, the global sandbox default, the secrets backend and Vault configs, and the active queue and cache pointers. Persisted config ids, versions and encrypted secrets are unchanged, so every stored row keeps loading (`scripts/settings-stored-rows.test.ts` loads an old-shape row for each set). Raw `ConfigService` stays only for rows addressed by a dynamic id (per strategy, user or connection).

  - `SettingsService.find(def)` and `findRedacted(def)` return `undefined` for a row that was never saved (`get` still returns the default).
  - `defineSettings` takes `readScope: "type"` for a read that team-scoped users may use while only a global rule writes; generated redacted outputs keep their defaults.
  - `toJsonSchema` and `toInputJsonSchema` live in `@checkstack/common` (still re-exported by `@checkstack/backend-api`).
  - New `SettingsForm` in `@checkstack/ui` renders a plain settings section from the definition (the notification retention and the sign-in registration sections use it).

  BREAKING CHANGES:

  - `auth.getRegistrationSchema` and `notification.getRetentionSchema` are removed; render the form from the settings schema (`SettingsForm`).
  - `auth.setRegistrationStatus`, `auth.setMcpOAuthSettings`, `notification.setRetentionSettings` and `healthcheck.setPlatformNotificationDefaults` return the saved settings instead of `{ success }` or nothing.
  - `readGlobalSandboxDefault`, `writeGlobalSandboxDefault` and `createSandboxPolicyService` take `settings` instead of `configService`; `globalSandboxDefaultConfig`, `backendConfigVersioned` and `vaultConfigVersioned` are replaced by `globalSandboxDefaultSettings`, `backendConfigSettings` and `vaultConfigSettings`; `createBackendConfigStore` and `createVaultConfigStore` take `settings`.
  - `HealthCheckService` takes a `SettingsService` as its fourth constructor argument (was `ConfigService`), and the health-check router option `configService` is now `settings`.

- fe5dedc: Settings show only what you can change. Organization and Platform settings pages (Teams and access, Secrets, Integrations, GitOps, Telemetry and its stream sections, Queue and cache, Plugins, Satellites, Script packages) now appear in the settings menu, settings search, the command palette, `command.findSettings`, the sidebar and the route guard only for a person who can change something on them: the manage-level rule (or `operate` for a GitOps sync) or a team capability (owner, editor or creator grant, team manager). Read-only callers such as a Viewer no longer see them, and every signed-in user no longer sees Secrets. Opening such a URL shows the standard "Access denied" state with one line saying who can change it, derived from the gate. Read rules and read procedures are unchanged, so secret pickers, integration pickers and sync status keep working.

  - `@checkstack/common`: new `managesAnyTeam` gate clause and principal fact, and `auditSettingsChangeGates` (run by `bun run check:manage-capabilities`) that fails on a read-level, member-level or open gate on an Organization or Platform section.
  - `@checkstack/auth-common`: `getMyAccessRules` also returns `managesAnyTeam`, `getMyTeams` also returns `managedTeams`, and a new service-only `isTeamManager` procedure lets the command palette and agents use the same team-manager gate. Teams and access is gated on managing a team instead of membership. Profile gains a read-only "Your teams" section listing the person's teams and role in each.
  - `@checkstack/command-backend`: the settings principal includes `managesAnyTeam` so `findSettings` and palette settings results match the UI.
  - `@checkstack/frontend-api`: `NavVisibilityContext` and `isNavEntryVisible` carry `managesAnyTeam`.
  - Welcome tour: telemetry and GitOps steps that opened a settings page are now offered at the level that can change it.
  - `@checkstack/common`: `describeWhoCanChange` and `describeWhoCanChangeRoute` derive that line from a settings gate or a route guard (global rule, team capability or procedure gate).
  - `@checkstack/ui`: `AccessDenied` takes an optional `hint` line; new stories for `SchemaTree`, `TimeZoneBoundary`, `CaptionWithDelimiters` and the hinted denied state.

- fe5dedc: Sign-in methods get a setup page each. Settings > Sign-in > Sign-in strategies is now a list of compact rows (icon, name, Enabled / Disabled / Not configured badge, how many accounts signed in with it, and a Set up or Edit link) instead of expandable cards with long inline forms. Each method opens `/settings/sign-in/strategy/<id>`, built on the shared connector setup kit: a collapsible "Before you start" section with the method's setup steps and the URLs to register at the identity provider (GitHub callback URL, SAML ACS and metadata URLs) with copy buttons, the method's settings in sections, a Test section and a Status switch that explains a disabled method cannot be used to sign in. Saving still refuses a change that would leave no administrator with a working sign-in method, and says so in full next to the Status switch.

  - `@checkstack/auth-common`: new `auth.testStrategy({ id, config? })` procedure returning `{ ok, message, details?, durationMs? }`. It tests a DRAFT configuration without saving it (a blank secret uses the stored one) and has the same authorization as `auth.updateStrategy` (`auth.strategies` manage, global). `auth.getStrategies` now also returns `userCount` (one grouped query), `setupUrls` and `testable` per strategy. New settings sub-route `strategyEdit`.
  - `@checkstack/backend-api`: `AuthStrategy` gains optional `test({ config })` (check a draft against the real system; resolve `ok: false` for a transport or handshake failure) and `setupUrls({ baseUrl })` (the URLs to register at the identity provider), plus the `AuthStrategyTestResult` and `AuthStrategySetupUrl` types.
  - `@checkstack/auth-ldap-backend`: the test connects, binds with the service account and runs the user search once, reporting how many entries matched (never their data). Entry point: `testLdapConfig`.
  - `@checkstack/auth-saml-backend`: the test fetches the IdP metadata URL fresh (or parses the pasted metadata, or checks the manual URL and certificate) and reports the entity ID and signing certificate expiry; an expired certificate fails. The ACS URL now comes from one shared helper used by the sign-in and the setup page. Entry point: `testSamlConfig`.
  - `@checkstack/auth-github-backend`: the test checks the client ID and secret format only and says so (GitHub cannot verify them without a sign-in). Entry point: `testGithubConfig`.
  - `@checkstack/ui`: `useConnectorSetup` / `ConnectorSetupLayout` accept `leadSections` and a `lead` slot for sections that come before the schema's (such as "Before you start").
  - `@checkstack/auth-frontend`: the old expandable `AuthStrategyCard` is removed. It was an internal component, not part of the package's public API.

- fe5dedc: The SLO health check picker offers only the checks assigned to the picked system.

  - `field.resource` takes `within: "<sibling field>"`: the picker then lists only the children of the resource picked in that field, through the type's inheritance edge, and nothing until one is picked. `defineForm` rejects a `within` that names an unknown field or the field itself.
  - `auth.pickResources` accepts an optional `withinParentIds` input that narrows the caller-scoped result to the children of those parents.
  - `ScopedResourcePicker` takes a `withinParentIds` prop.
  - `slo.createObjective` and the SLO GitOps kind reject a health check that is not assigned to the objective's system with a clear error. Before, any check id was accepted.

- fe5dedc: Team channels UI. A team's page gets Channels (add from the strategy's address form or picker, verify with the code, turn on or off, remove) and Following cards for the team's managers and notification admins, through the new `TeamDetailSectionsSlot` of `@checkstack/auth-frontend`. The Follow menu gets "Follow for a team" for the teams you manage.
- fe5dedc: Rebuild the team page around the systems a team looks after, with an Also covers summary, members, and direct grants. Add four-role pickers with one-line explanations (Owner only for sharers), inherited Managed by lines (via System X (Team Y, Responder)), and MissingAccessNotice with a Why can't I? link. Exports: TeamRolePicker, MissingAccessNotice, ResourceManagedBy inheritedFrom.
- fe5dedc: A sign-in method itself decides whether it is set up, like a notification channel does. A strategy can declare `isConfigured({ config })`, and `auth.getStrategies` returns the answer as `configured`. The list of sign-in methods no longer guesses from the filled-in fields: LDAP with only its example server, SAML without an identity provider and GitHub without its app count as "Not set up", even when they are switched on.

  Refused LDAP sign-ins now say "Username or password is not right." and the setup and sign-up refusals of the server say what to do next.

- fe5dedc: Signing in, signing up and the first setup work the same way on every card, and every card has a next step.

  - After you create the first administrator, Checkstack signs you in and opens Home. The sign-in form no longer appears in between. If only the automatic sign-in fails, the page says that your account is ready and has a "Sign in" button.
  - Wherever you choose a password (setup, sign up, reset, change, new user) you see the same list of rules, which ticks while you type.
  - A refused sign-in is shown as an error ("Email or password is not right."), and a server that does not answer is no longer silent.
  - When the sign-in methods or the sign-up options cannot be loaded, "Try again" loads them.
  - Sign-up, reset and sign-in answers do not say whether an account exists. The error page shows no internal codes.
  - A reset link's token leaves the address bar as soon as the page has read it. A link that was used in the meantime leads to a new one.
  - "Change password" is a normal settings page. A wrong current password is shown at its field.
  - The page that asks whether an app may connect says "Allow access?" and explains what to do when its link is incomplete.

- fe5dedc: Settings > Teams and access > Visitors and the visitor line on the Roles tab say what people who are not signed in can really open, including what is open by default. "Nothing" is now a change when something is open, takes all of it away, and says before saving that published status pages, public dashboards and wall screens close too. "Choose yourself" can open public dashboards without "View systems".
- fe5dedc: 1.0.0 API sweep of the platform packages (auth, secrets, gitops, integration, notification, automation, ai, announcement, queue, cache, script-packages, plugin manager, api-docs).

  Every caller in the repo (frontends, backends, SDK, screenshots, docs, AI guidance) is updated. Public inputs gained `.max` bounds, `.int().min()` counts and `.describe()` text; `meta.ai` is unchanged except where noted.

  BREAKING CHANGES:

  - auth: `accessRules` is renamed `getMyAccessRules` (REST path `/api/auth/getMyAccessRules`).
  - auth: `deleteUser`, `deleteRole`, `deleteApplication`, `regenerateApplicationSecret` and `deleteTeam` take `{ id }` instead of a bare string.
  - auth: `getEnabledStrategies` no longer returns the legacy `type` field; use `clientFlow`.
  - auth: stricter input bounds (ids max 200, names max 100, descriptions max 500, passwords max 1024, relation and access-rule arrays capped).
  - gitops: removed the deprecated secret proxies `listSecrets`, `createSecret`, `rotateSecret`, `deleteSecret`, `getSecretUsage` and the `gitopsAccess.secret` access rules; use `secrets.*`. Rotating or changing a secret still re-syncs referencing entities through `secretsChangedHook`.
  - gitops-common: removed the `secret-field` compat re-exports; import them from `@checkstack/secrets-common`.
  - integration: `getConnection`, `deleteConnection`, `testConnection` take `{ id }` and `updateConnection` takes `id` instead of `connectionId`.
  - integration: provider info no longer carries `supportedEvents` / `configSchema`; removed the unused webhook subscription, delivery log, event info schemas, signals and status-kind exports from `@checkstack/integration-common`.
  - announcement: `dismissAnnouncement` takes `{ id }` instead of `{ announcementId }`; stricter title (200) and message (5000) limits.
  - pluginmanager: `events` is renamed `listEvents`.
  - notification: removed the unused service procedures `createGroup`, `deleteGroup`, `getGroupSubscribers`, `bulkSubscribe` and the unused schemas for external payloads, preferences and transactional results.
  - ai: `listConversations` takes an optional `{ limit }` (default and max 100/200) and is now bounded.
  - cache: `listEntries` default limit 50 (max 200); queue: `listJobs` default limit 50.
  - api-docs-frontend: removed the deprecated `apiDocsRoutes` re-export; import it from `@checkstack/api-docs-common`.
  - gitops: `listProvenance` is paginated (`limit` 1-100 default 20, `offset`) and returns `{ items, total, limit, offset }` instead of an array; it gained a `kind` filter, and its input is no longer optional. A new `listSyncedProvenance` (not AI-exposed) returns the synced entries for editor lock indicators, capped at 5000 with a `truncated` flag.
  - gitops: provider and provenance string fields are bounded (target 500, path pattern 1000, base URL a URL up to 2000, token 4096, sync interval 60-86400 seconds).
  - integration: `updateConnection` validates the merged config against the provider schema (BAD_REQUEST with per-field issues) and only maps a genuine missing connection to NOT_FOUND; other errors are no longer reported as NOT_FOUND.
  - notification: `markAsRead` and `deleteNotification` take `id` instead of `notificationId`.
  - common: shared `ResourceIdSchema` (`z.string().min(1).max(255)`); every id input in the platform contracts now uses it, so ids longer than 255 characters or empty are rejected.

- fe5dedc: Add the welcome tour: a per-person side panel of short chapters that say what the signed-in user can do, with a Home welcome card, a "new for you" prompt for features that became usable for them, a Help menu entry and assistant support (`tour.listMyChapters`). Every verdict (chapters, steps, actions) is derived from the contract and includes team-scoped access (team grants, creator grants, system inheritance), not just global rules. Each plugin contributes its own chapter; `check:tour` fails CI when a listed route has none. Replaces the Getting started checklist on Home with a First steps chapter.
- fe5dedc: A plugin can show its own logo without a core edit (H12).

  BREAKING CHANGES:

  - New `PluginIcon = IconName | { svg: string } | { url: string }`, `pluginIconSchema`, `sanitizeSvg({ svg })` and `isAllowedIconUrl({ url })` in `@checkstack/common`. `RegistryDefinition.icon`, `registryMetaDtoSchema.icon` and every registry, strategy, provider, kind, flow-node, problem-kind, AI tool and automation outcome `icon` field widen from the closed lucide/brand name (or a bare string) to `PluginIcon`; code that read these fields as an icon NAME must handle `{ svg }` / `{ url }` (render with `DynamicIcon`).
  - `DynamicIcon` (`@checkstack/ui`) now takes a `PluginIcon`; `{ svg }` is sanitized and rendered inline, `{ url }` as an `<img>`. `ActionCard`, `ConnectorTypePicker`, `ProviderCard` and `ProviderTypeIcon` icon props are `PluginIcon`.
  - The wire schema of the affected `icon` fields changed from a string to a string-or-object union; `api-snapshots` were regenerated with `--accept-breaking` (RC phase).

- fe5dedc: A connected app can change things with only the rules it names. It asks for `checkstack:level:safe` or
  `checkstack:level:all` together with its rules (for example `catalog.system.manage`). Before, every level that allowed
  changes also stood for every rule, so an app that asked for a few rules only got a read-only connection. The consent
  page and the list of connected apps say that such an app is limited to what it named.

### Patch Changes

- fe5dedc: Security fix: procedures scoped by a parent (`instanceAccess.parentScope`, for example "incidents for system X") now enforce their own access rule. Before, anyone who could read the system could call `incident.getIncidentsForSystem` (and the maintenance, SLO, health, dependency, anomaly and acknowledge equivalents) without holding `incident.incident.read`.

  A call is now allowed when the caller holds the procedure's own rule (anonymous: in the Anonymous role) and has access to every parent, or, for users and applications, when a team grants them the matching action on every parent (a team that can read system S may read S's incidents; a team that can manage S may do manage-level things on S's attached data). The bulk (`recordKey`) variant applies the same check per record. The frontend gate (`resolveProcedureGate`, `useProcedureAccess`) and the AI tool visibility follow the same rule.

  Callers who relied on system access alone now need the feature rule or a team grant, for example health-check configuration and association reads on a system need `healthcheck.healthcheck.read`.

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Permissions and pickers stay complete.

  - A plugin that does not load at one start no longer loses the detailed permissions that roles were given for it. They are only removed when the plugin is uninstalled, and the role can still be edited meanwhile without losing them.
  - Pickers for systems, health checks and other things show every entry exactly once when you load more, also beyond 500 entries.

- fe5dedc: Connecting an AI tool grants exactly what the approval page shows.

  - **Allow** is available once the page knows what the connection may change. A read-only connection no longer holds permissions to change things, and the page lists what the app gets instead of what it asked for.
  - An approval that does not name what it allows is refused, and a connection that holds no write level is read-only. An app connected before write levels existed that was granted single permissions by name has to be connected again to change things.
  - Apps can only be added through the registration that administrators control.
  - AI tools can no longer be turned on with a plain `http://` address that is not this machine; the message says which address to change. An installation that has them on already starts normally again and logs why AI tools cannot connect.

- fe5dedc: Deleting a user or resetting a password ends every access at once.

  - A user can be deleted whatever they created. API applications they created keep working and move to the administrator who deleted the user; replace the secret of any application whose key that person may still know.
  - Deleting a user, signing out and resetting or changing a password take effect at once on every pod.
  - A password reset also revokes personal access tokens and disconnects AI tools.
  - People who sign in only through a provider such as LDAP, SAML or GitHub can no longer add a password with **Forgot password**, because it would outlive their account at the provider. Administrators can allow it with **Allow password for provider users** under **Settings > Organization > Sign-in > Registration**. Each password added this way is in the identity audit log.
  - A reset message that cannot be delivered no longer disturbs the backend; the error is logged.

- fe5dedc: The SAML button on the sign-in page starts the sign-in again instead of showing "Page not found", and signing in only ever opens a page of your own Checkstack.
- fe5dedc: A private resource always keeps a team that can open it. Deleting a team, or removing it from a resource, is refused while it is the only team that can open something private, and the message names what would be lost. Give another team access, or make it visible to everyone, and try again. Removing the last team in the **Access** section of a resource still ends its privacy first. If the team cannot be removed after that, the resource is private again.
- fe5dedc: Emptying the description of an incident, a maintenance window, a system or a team removes it. It was reported as saved before, but the old text stayed.
- fe5dedc: An open editor stays on the page when a background refresh fails, for example while the server restarts. It was replaced by an error before, and what you had typed was lost. The same holds for the settings of a system and of a log, metric or trace stream, for a half-written update of an incident or maintenance, for a secret you are replacing, and for a dependency you are editing. The page says that what it shows could not be refreshed and offers to try again.

  What you type in the settings of a system or in your profile while a save is running stays an unsaved edit. It was thrown away or shown as saved before.

  Plugins: set `keepOnError: true` next to `gcTime: 0` on a read that seeds a form. `useEditorForm` does it for you. The failure of the last refresh stands in `refreshError` of the ready read. `QueryBoundary` shows it; elsewhere use the new `RefreshFailedNotice` of `@checkstack/ui`.

- fe5dedc: Holding or double-pressing Ctrl/Cmd+S on a "New ..." page creates one record, not several.

  `useSaveShortcut` needs a `pending` value: whether a save is running, the same value the save bar gets.

- fe5dedc: A session with a long IPv6 address no longer makes the Profile page wider than a phone.
- fe5dedc: An AI tool's authorization continues after signing in with LDAP or SAML. When
  somebody else signs in from another tab, nothing read for the person before
  stays on screen.
- fe5dedc: Faster first load on slow links: inline small shared chunks (about 570 boot requests become about 190, with a build guard that fails if a singleton module is duplicated), `modulepreload` the App chunk and start the session request at HTML parse time (reused by the auth client, one request), load `rehype-raw` (parse5), Ajv and `fast-xml-parser` on first use, and align `lucide-react` to one version.
- fe5dedc: The identity audit trail records a directory team sync apply.

  - `@checkstack/auth-common`: the `team-sync-applied` action, written through the existing `auth.recordIdentityAuditEvent` (a Backstage team sync apply appends one entry with the acting admin and what it did).
  - `@checkstack/auth-frontend`: the audit list labels the new action "Applied a directory team sync".

- fe5dedc: Date cells in the traces list, plugin events, connections and link requests never wrap (DateTimeText, full date on hover).
- fe5dedc: The "waiting for approval" page after a sign-in that matched an existing account no longer reads "Authentication error" with a red alert: it says the sign-in worked and is waiting, as an info alert, above "Send me a code". Connecting LDAP (a form strategy) under Settings > Profile > Sign-in methods now refreshes every profile query, so the email's "Not verified" badge updates when the directory verified the address, without a reload.
- fe5dedc: Reads of global-only procedures are gated on their own contract (`useGatedQuery`), so a caller without the global rule, such as a team member whose access comes from team grants, no longer fires a guaranteed 403 (the anomaly feed on the Systems page was one). The Systems list is gated on `listSystems`, so a team member with a grant on a system opens the list of the systems they can read, and the system badges (health, incidents, maintenance) read their bulk data through each procedure's own gate, so team-owned systems show their health instead of "No data".
- fe5dedc: A plain team member now sees their team's channels and follows read-only under Settings > Profile > Your teams, as the docs describe (they cannot open the team's page, so the read-only cards were unreachable). Every environment list behind the health-check editor, stream environment fields, wall links, the catalog manager and the anomalies page is gated on the caller's access instead of firing a 403 for a team member without the global environment rule.
- fe5dedc: System hub fixes for a team that owns a system without a global role, found in the 1.0 browser verification:

  - The Checks tab and the Overview's health-check card were empty for such a team although every call behind them succeeds: the hub's coarse read gate now also lets in a team grant on the system itself (what is attached to a system inherits read from it), while each query keeps its exact per-procedure gate.
  - `useProcedureAccess` (and so `useGatedQuery`) gates a call of a `listFilter` list like the backend does: the global rule or a team grant giving a readable object of the type. It treated the call as open and fired a guaranteed 403 (the Automations probe for a team with no automation). New `resolveCallGate` in `@checkstack/common`; the test personas use it too.
  - A `parentRecord` read (`getMaintenanceWindowsForRange`) no longer answers 403 to a team that owns the system when the result is simply empty; it is forbidden only when the caller has no grant of the parent type at all.
  - The health-check overview and its card gate their environment and maintenance-window lookups on the caller's access and name a system's own environments without the global environment rule.
  - The system rail lists a status page once per label instead of once per widget ("Test on Test" five times, "5 status page components").

- fe5dedc: Small buttons, chips, presets and switches keep their compact look on phones and tablets instead of growing into tall boxes, and text links that stand alone are now as easy to tap as buttons.

  For plugin authors, `@checkstack/ui` has three new classes: `touchTargetSmall` and `touchTargetTiny` for a small control with a border or fill, and `standaloneLinkClass` for a text link outside a sentence.

- fe5dedc: Fix three small product bugs found while updating the browser tests to the new wording.

  - Automation explanations format the "current time" instant explicitly (month, day, year, time, UTC), so the text no longer changes with the ICU version of the runtime.
  - The Secrets page and the Teams tab show their "Add secret" and "New team" button once, instead of twice while the list is empty. The secret detail page no longer says "Unknown storage backend" while the storage settings load.
  - The incidents list keeps its table and filters on screen while "Show resolved" or a status filter loads, instead of swapping the whole page for a spinner. `useAllPagesQuery` gains an optional `keepPrevious` flag for this.

- fe5dedc: Count nouns are now pluralised through `countLabel` instead of a hard-coded
  plural, so the UI never prints "1 runs", "Delete 1 systems", "1 spans" or
  "1 records".

  `@checkstack/common` exports `countLabel({ count, singular, plural? })`, which
  returns "1 run" / "3 runs" (the plural defaults to the singular plus "s";
  irregular nouns such as "series" pass `plural` explicitly). Every frontend,
  common and backend surface that interpolated a count before a plural noun now
  uses it, and the delete-confirm dialogs read "Delete this system?" instead of
  "these 1 systems". A new `scripts/count-plurals.test.ts` guard fails on any
  count interpolation followed by a plural noun in a frontend or common source.

- fe5dedc: Count wording and shared test helpers: counts in the secrets backend switch notice, the anomaly headline and the sign-in method user count use `countLabel`, and the connection test duration uses the shared `formatDuration` (so 1250 ms reads "1.2 s"). `@checkstack/test-utils-backend` now exports `runProbe` (drives a strategy and collector the way the executor does) and `createVendorRedirect` (test-only fetch origin redirect) instead of per-plugin copies.
- fe5dedc: Remove dead frontend code and unused dependencies, and move the hand-rolled system pickers to `ResourcePicker`.

  - Helpers and components only tests or stories used are deleted, along with about 90 unused package dependencies.
  - `variant="outline"` buttons use `variant="secondary"`.
  - Stream system links, the status page environment filter, the wall-link system and team pickers and the automation state-entity picker are searchable `ResourcePicker`s. Stream links offer only the systems you may link, searched on the server.
  - Every global-only or type-scoped read goes through `useGatedQuery`, so a team-scoped user no longer triggers a request that always returns 403 (automation editor registries and templates, status page widget types, secrets, platform notification defaults, trace stream picker, dashboards, telemetry source types and bindable streams).

- fe5dedc: A frontend API is checked against its ref. `FrontendPlugin.apis` used to accept any factory for any ref, so a wrong implementation compiled and failed in the first component that called it.

  BREAKING CHANGES:

  - `FrontendPlugin.apis` takes `defineApi({ ref, factory })` values. A raw `{ ref, factory }` object no longer compiles, and neither does a factory that returns another type than the ref was created with.

- fe5dedc: Reads and writes of the plugin client have Checkstack's own types. The library that keeps the cache is an implementation detail now, so a new major of it does not break a plugin. Caching, retries and invalidation work as before.

  BREAKING CHANGES:

  - `useGatedQuery` and the other gated reads take `GatedReadOptions` instead of TanStack Query's options: `keepPrevious: true` replaces `placeholderData`, `signalScope: "plugin"` replaces `meta: signalScopeMeta`, a `refetchInterval` function gets the last answer instead of the query object, and `retry` only accepts `false`.
  - `useMutation` takes `MutationProcedureOptions` and returns `MutationResult`, without the fields only TanStack Query knows.
  - `@checkstack/frontend-api` no longer exports `useQueryClient`, `QueryClient`, `QueryClientProvider`, `AppQueryClient`, `retryRead` and `retryReadOnMount`. Refresh another plugin's reads with `usePluginQueryInvalidation()`, and change a cached answer with `client.<procedure>.useCachedRead(input)`.
  - `renderPlugin()` returns `refetchAll()` instead of `queryClient`.

- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: Polish the remaining editor and dialog error handling.

  - `SchemaForm` takes an optional `formId`, set as the `id` of its `<form>`. A submit button outside the form (a dialog footer with `saveBar="none"`) submits it with `<Button type="submit" form={formId}>`, running the form's validation, and Enter in a single-line field submits as in any form.
  - The shared create-stream dialog (log, metric and trace streams) submits through `formId` instead of a manual Enter handler.
  - Adding a user no longer shows a failure toast on top of the inline error in the dialog.
  - Rotating a secret and saving its rotation policy show a failure inside the dialog instead of a toast; the error clears when the dialog closes.
  - The GitOps provider editor's blockers jump to the nested field that is invalid (or its nearest rendered parent) instead of the top-level field.
  - The docs index reflects the `formId` note on the forms and fields page.

- fe5dedc: Edit dialogs offer "Save changes" only once something changed: teams, groups, satellites, roles of a person, pronunciations, replacement schedules, dashboards on Home, updates and links of incidents and maintenances, and dependencies. Changing a storage place asks with the same words as its button. A role that starts from scratch no longer says that nothing is ticked when it has permissions.
- fe5dedc: Small visual fixes from the last look at the whole app.

  - A dialog with a form no longer has an empty strip below its buttons.
  - The chosen tab is fully visible on a phone; the arrow at the edge no longer covers it.
  - The outline that shows where a settings link leads goes away when you follow the next link.
  - Assistant memories stand on cards like other lists, and their labels are readable.
  - A job that is about to run says "now" instead of "just now".
  - A clean-up that found no files says "nothing to delete".
  - The description of an on-call schedule or an escalation policy says that it is optional.

- fe5dedc: A new on-call schedule or escalation policy no longer shows errors for fields you have not reached yet. The "New user" dialog says what the Viewer role really shows, and two messages on Home name what could not be loaded.
- fe5dedc: Fix slow regular expressions on user- and config-supplied input (CodeQL js/polynomial-redos). `@checkstack/common` exports `trimTrailingSlashes`, a linear replacement for `value.replace(/\/+$/, "")`, now used everywhere that pattern was. `stripUnsafeMarkdownLinks` in notification-backend parses links with a linear scanner instead of a backtracking regex, with the same results.
- fe5dedc: The fields of the automation editor line up again: Group, with its line of help, no longer sits lower than Name and Description. The owning team picker is now a field like every other one, with its help line above the control.
- fe5dedc: Build hand-made forms from `Label`, `FormRow` and `FormGrid` so side-by-side fields line up (shared control height, subgrid tracks): raw `<label>` elements, hand-rolled two-column grids, per-control `h-*` classes and native `<datalist>` inputs are replaced. The oncall time zone field is now a searchable picker and the HTTP header name field a suggestion input.
- fe5dedc: Health check editor: fixes from the post-build UX review.

  - **What to check** shows only the fields you must fill. Every optional setting of the type and of each check item sits under one **More options** disclosure, grouped by **Check settings** and check item; it names what you changed and opens by itself when a value differs from its default.
  - The test panel grades the sample live with the current rules (the shared `@checkstack/common` assertion evaluator, the same subset the rule editor grades), so the verdict, the rule list and the footer's **Last test** line always agree. What the request did is shown apart as **Request completed** or **Request failed**.
  - The test panel docks beside the page from 1536px and steps aside while a code editor has focus. Narrower, **Test** in the footer opens a non-modal drawer along the bottom, so a picked value can be seen landing as a rule (**Show rule** jumps to it). The test hint can be dismissed.
  - The inline **Test script** panel under a script check item is removed: **Test now** runs scripts with the real context of the system and environment you test as.
  - The section index marks the section you are reading (and the last one at the end of the page) and opens a collapsed section before scrolling to it; a `#hc-section-*` deep link does the same.
  - Save reads **No changes** (disabled) on an unchanged existing check; the footer summary is shortened at a word and expands to a full list. The summary names the runs a day over environments and locations and what each added or changed system sets for itself.
  - Leaving with unsaved changes through an in-app link now asks first, on a new check as soon as a type is picked.
  - Resuming a paused check applies without a confirm, and the paused banner offers **Resume**. The breadcrumb shows the check's name.
  - Type chips are one tab stop with arrow-key navigation (focus moves, Enter or Space picks), and **More types** is a link outside the radio group. The add-system picker is labelled "Add a system to this check".
  - **Change the platform defaults** opens the notification defaults section of the settings page; the retention summary reads "Built-in data retention".

  `@checkstack/healthcheck-common`: `describeHealthCheckDraft` accepts an optional `runVolume` (`{ runsPerDay, breakdown }`) and appends the runs a day to the schedule line. The "How often" description no longer names the stored unit (the duration hint carries it).

  `@checkstack/auth-frontend`: `ScopedResourcePicker` accepts an `aria-label` for the search field.

- fe5dedc: Plain-language copy and type names across health checks.

  - Health check types use sentence-case names without "health check": "HTTP or HTTPS", "Script", "TLS certificate", "TCP port", "Game server (RCON)", "DNS", "SSH" and so on, with plain descriptions. The list's "Strategy" column and "All strategies" filter are now "Type" and "All types". The review summary reads "runs a script check every minute" (not "a Script check every 1 minute"); `everyInterval` is exported from `@checkstack/healthcheck-common`.
  - Config fields carry plain titles and descriptions (also served to AI agents as JSON Schema): "Blocked IP ranges", "Proxy URL", "Send a trace header", "Working directory", "Environment variables", "Secret environment variables", "Server name (SNI)", "Reject untrusted certificates" and more. Timeouts are titled by scope: the inherited strategy timeout is "Check timeout", item timeouts "Request timeout", "Script timeout", "Ping timeout", "Greeting timeout". No "collector", "assertable" or "whitelist" in UI copy.
  - Code fields: "Start from a template..." always shows its placeholder, is offered on a script you wrote too, and replacing that script shows an inline Undo (`applyStarterChoice`). The trigger text truncates. A script field's long how-to description folds under a collapsed "How scripts work", rendered as markdown.
  - `ResourcePicker` renders its list in a portal anchored to the search field, so a dialog's scroll area no longer clips it (the quick start's system picker).
  - The result tree leads a labelled field with its label ("Status code (statusCode)").
  - Anomaly per-metric settings name each metric by its label and check item ("Status code (HTTP request)") with the stored path secondary, and the copy no longer says "template" or "assignment".
  - The owning-team picker's no-team choice is "No team (access by role)" and says who can see and edit such an item, instead of "created as a global resource".
  - Settings > Health checks shows the built-in status thresholds (2/5) and run history retention (7/30/365) read-only with where a check sets its own (`builtInHealthCheckDefaults`, `describeRetention`), and says "every check uses these unless it sets its own".
  - Quick start: "Create check" is the one primary entry; Quick start is the quieter shorter path. "Create and start" is always shown, disabled with a hint until a system is picked (`createAndStartBlocker`). The empty state offers the quick start and the full editor.

- fe5dedc: Fix the health check pages for a team-scoped user with no role.

  - Provenance locks, environment labels and secret names now query through the gate, so a team user no longer hits a 403 on every page.
  - The health checks list, landing stat, dependency panels and dashboard badges read status through the system-scoped procedure gate instead of the global status rule, so a team user sees status and system counts.
  - After "Save and start" the Test panel keeps the chosen "Test as" system.
  - "Test now" is disabled with a reason on a check you can only view.
  - The read-only banner no longer tells you to ask your own team.

- fe5dedc: "No owning team" is now the one label for something no team owns, on every page. `@checkstack/common` exports it as `NO_TEAM_LABEL`, with `owningTeamSummary` for the closed "Owning team" section of an editor. The owner badge stays empty while the owner is still loading or could not be read, instead of claiming that there is none.
- fe5dedc: The last pages follow the shared patterns.

  - All settings pages use one card style and two widths.
  - Lists that scrolled sideways on a phone become cards: systems in the catalog, systems of a health check, results of an automation, wall links, search statistics and error codes. The details of a result open in a dialog.
  - Everything that could not be loaded says so in the same words and offers "Try again".
  - The settings page "Search and navigation statistics" is now called "Search statistics", so its name fits the sidebar.
  - A page opened by its address starts at the top.

- fe5dedc: The "Waiting for approval" page of an account link request now notices when the request is denied ("This wasn't me" or an administrator) and shows "This request was declined" with a way to start over, instead of waiting forever.

  - `getPendingLinkByCode` returns `{ status: "none", denied: true }` while the browser's link flow is still valid and its request was denied. `denied` is a new optional output field; the existing shapes are unchanged.
  - "This wasn't me" keeps the browser's link flow (it expires on its own) and clears its open code instead of deleting it, so the waiting browser can read the denial. Sending or confirming a code for a denied request still fails with `no-pending-link`.
  - The waiting page polls `getPendingLinkByCode` every 5 seconds while the request is pending.

- fe5dedc: The people in "Managed by" are readable: the email address has the normal small text size and full contrast, and long addresses wrap.
- fe5dedc: Fix the bottom of every page sitting under the browser toolbar on phones. On Firefox for Android (and other mobile browsers) the last row of a page, such as Home's "Customize home", was hidden behind the browser's bottom toolbar and the system gesture bar and was hard to reach. The app, kiosk, sign-in and status-page screens now size to the visible viewport instead of the full-height one, the page reaches under the system bars and keeps its content and the bottom bars (save footer, toasts, drawers, the Test panel) clear of them, and the loading screen matches. Desktop layout is unchanged.
- fe5dedc: Modal backdrops are a dark veil in both themes: a new `scrim` token replaces `ink` at 40%, which turned near-white in dark mode. When dialogs or sheets stack, only the bottom one tints the page, so the screen no longer darkens with each layer.

  `Input` gains `appearance="bare"` for a borderless field inside its own framed row. The command palette search, the resource and user pickers and the health-check "assign to system" search use it. Zeroing only the ring width by hand left the 2px focus-ring offset painting a frame around the palette's search field.

- fe5dedc: Stop showing a record's raw id where its name belongs. Fallbacks such as `name ?? id` now show "Unknown person", "Unknown system", "Unknown stream" and similar wording, job and trace ids that must stay visible render through `IdText`, and a few labels that quoted an id (for example "Run 1a2b3c4d" and "Clean up <namespace>") now use plain words.
- fe5dedc: A procedure with no access rule no longer crashes a page. `resolveProcedureGate` threw for such procedures, so in rc.5 the system Checks tab ("Plugin contribution healthcheck.system-tab.checks failed to load") and the guest Home section crashed. It now returns a typed rule-less gate that every caller must handle, and the real access API agrees with the test persona API: a rule-less procedure admits every caller its userType admits, and a post-filtered read that needs sign-in no longer admits a guest.

  BREAKING CHANGES:

  - `resolveProcedureGate` and `resolveCallGate` return `ResolvedProcedureGate` (`ProcedureGate | NoRuleGate`) instead of throwing for a procedure with no access rule. Narrow on `kind === "noRule"` before reading `accessRule`.

- fe5dedc: A GitHub "Connect" started from an account still on its administrator-set password now lands on the auth error page with a readable reason instead of a raw 403 JSON body.

  better-auth's explicit-link callback does not map a thrown `APIError` body `code` to an error redirect: it answers with the error as-is. The refusal is now shaped as the redirect itself (an `APIError("FOUND")` with its own `Location`, like the waiting-page redirect), sending the browser to the auth error page with the new `bootstrap_connect_refused` code. The error page maps that code to the shared `BOOTSTRAP_CONNECT_REFUSED_MESSAGE`, so the person sees what to do (sign in with that method from the sign-in page) rather than a JSON blob.

  Every other `APIError` the account-linking hook throws now carries a body `code` too, so none of them can surface as raw JSON.

- fe5dedc: Migrate frontend plugins to scoped, branded extensions, the `tour` and `mentions` fields and slot-based registration; per-row slots declare a `contextKey`. Extension ids are unchanged except the status page tour contribution (`statuspage.tour`, non-persisted).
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

- fe5dedc: Plugin UX hooks. `useMutation` / `useGatedMutation` take `toast: { ok?, fail }` and every in-repo mutation toast uses it. `@checkstack/ui` adds `useConfirm` with `ConfirmProvider` (mounted once by the host), `useEditorForm` and `QueryBoundary`; confirmation dialogs, editor pages and list ladders across the frontends are migrated to them, and redundant same-plugin `refetch()` calls after mutations are removed. `@checkstack/catalog-common` adds `defineSystemTab` and `defineSystemTabSection`, and every system hub declares its tab from one typed query procedure with the read access derived from the contract (the dependencies tab is now gated by its query's read rule). `@checkstack/frontend-api` exports `createRegisteredContext`, the mutation feedback context and the typed query procedure helpers. `@checkstack/ui` also adds `withToast`, `useUnsavedChangesGuard` and the `QueryBoundary` `queries` / `idle` / `isMissing` props; `toast.fail` is optional. Nothing public was removed or changed incompatibly (additive only), so the bumps are minor. `DashboardView` (not exported from the package) loses its unused `deleting` prop.
- fe5dedc: Polish the small form dialogs so they read and behave alike: Add user, New application, Add secret (plus rotate and rotation policy), Add / Edit satellite and Rotate satellite token, the New log / metric / trace stream dialogs, New pattern, New dashboard and Dashboard settings, Add / Edit group, the AI skill editor, New wall link and Check an event.

  - Every dialog has a one-line description, labels tied to their inputs, helper text on non-obvious fields and focus on the first field.
  - The primary button names the action ("Create stream", "Add secret", "Create wall link", "Apply settings") and is disabled only while the request runs. Pressing it with something missing shows the reason inline next to the field instead of a dead button.
  - Enter submits (Ctrl or Cmd + Enter in the event checker's JSON box). Cancel is a ghost button left of the primary.
  - Server errors (a duplicate name, a refused create) show inside the dialog instead of only as a toast.
  - Dialogs whose height changes while open are pinned to the top (`anchor="top"`), and widths use the `size` prop.
  - The AI skill editor moved from an inline card at the top of the page into a dialog, so editing a skill from its details opens in place.
  - The three create-stream dialogs are now one shared dialog, so they look the same.

  The `@checkstack/ai-backend` docs index reflects the updated wall-link guide (the submit is now "Create wall link").

  BREAKING CHANGES:

  - `@checkstack/telemetry-frontend` no longer exports `CreateStreamForm` / `CreateStreamFormProps`. Use the new `CreateStreamDialog` (`CreateStreamDialogProps`), which renders the whole create dialog (title, owner team, details form, inline server error and footer) for a stream kind.

- fe5dedc: Porcelain visual sweep: the sign-in card, role, team and user cards are flat (1px border on the surface, no gradient, no shadow, no left accent stripe). Role and manager tags are flat bordered labels, hero icon wells are square, and only user initials stay round (avatars).
- fe5dedc: Second admin polish pass.

  - Auth pages (sign in, register, reset, consent, errors) share one card heading; sign-in errors say it once.
  - Team members have text actions ("Make manager", "Remove") and the list grows instead of scrolling; role editor summary and capability order read better.
  - Announcement dates use the shared picker; the list columns carry text beside their icons.
  - Queue jobs show a readable queue name instead of a truncated id; the memory queue's test-only delay setting is advanced and plainly worded.
  - Storage, outbound network, usage reporting, plugin install and satellite pages lose deployment jargon and duplicate text.

- fe5dedc: User-facing text uses American English throughout (canceled, color, behavior, labeled, catalog). Stored status values keep their spelling.
- fe5dedc: A configuration saved before a limit was tightened keeps working and can be saved again. Before, a health check whose timeout was above the new 10 minute limit failed every run after the upgrade, and other over-limit settings logged "save the config to fix" on every read while the save was refused.

  - A limit applies to new values only. A run, a delivery and an automation step use the stored value; an edit is refused only for the field that was changed to something above the limit. The same holds for a manifest in a Git repository that nobody touched.
  - New in `@checkstack/common` (and re-exported by `@checkstack/backend-api`): `parseConfigUpdate`, `isUnchangedStoredValue`, and `Versioned.validateUpdate`, `validateStored` and `parseStrictUpdateAssumingV1`. `parseStoredConfig` also tolerates a stored fraction of a field that is an integer now.
  - `prepareConfigSubmit`, `useConnectorSetup` and `useSchemaFormSections` in `@checkstack/ui` take the saved config as `stored`.
  - `validateDefinition` takes an optional `automationId`, the automation being edited.

- fe5dedc: Harden account linking:

  - **Connect is bound to the browser that started it.** A link intent token alone links nothing. The strategy binds it with the new `bindLinkIntent` service procedure, which checks the starting browser's signed-in session, and passes the bound `{ token, binding }` to `upsertExternalUser`. SAML keeps the binding in an HttpOnly, Secure, SameSite=None cookie between `/saml/login` and the ACS, so SAML Connect needs HTTPS. A Connect never syncs directory roles or profile fields.
  - **Link approvals respect delegation.** `decideAccountLinkRequests` and `markEmailVerified` refuse (outcome `forbidden`) a target user who holds access rules the caller does not.
  - **Admin-set passwords are retired.** They are removed, with the user's other sessions signed out, when the user gains an external sign-in: an invite link, a Connect, or roles added by directory sync. A password the user changed themselves is kept, and each removal is audited as `admin-set-password-removed`.
  - **Email addresses are unique regardless of case.** A migration renames existing case-variant duplicates (audited as `email-deduplicated`) and adds a unique index on `lower(email)`. Lookups are case-insensitive.
  - **`auth.explainAccess` hides what the caller cannot read.** It no longer names objects or attached systems the caller cannot read.

  BREAKING CHANGES:

  - `upsertExternalUser.linkIntent` is now `{ token, binding }` instead of a token string. Call `bindLinkIntent` with the request's `Cookie` header first.
  - The outcome enums of `decideAccountLinkRequests` and `markEmailVerified` gain `forbidden`.

- fe5dedc: A password an administrator set for a new user can no longer turn into the real person's access. The account stays in a bootstrap state (`user.admin_set_password`) until the real person takes it over: an invite's first external sign-in, an approved link request (by an administrator or by the owner with a code), or directory role sync adding roles. The takeover revokes every credential the account had: the password and other sign-in methods, every session, personal access tokens, OAuth grants, and OAuth clients the account registered. Changing or resetting the password no longer ends the bootstrap state, a bootstrap session cannot Connect another sign-in method, and owner code approval for such an account only goes to its verified email. Migration 0021 marks users invited before this release (an invite with a password) as bootstrap accounts; 0022 drops the old fingerprint column.
- fe5dedc: The "who can change this" line groups actions by verb ("manage teams, users, roles or applications") and keeps only the lower level when a resource is admitted at two levels. The sessions and AI agent cards on Profile now use the full page width like the other cards.
- fe5dedc: Adopt the shared `@checkstack/ui` components in place of hand-rolled equivalents (IconButton, Button, BackLink, Subheading, Panel, FormError, Spinner, QueryErrorState, ListboxOption, FactList, Disclosure, SegmentedControl, OptionCardGroup, RadioGroup, CodeBlock, CopyableValue, Table, DateTimeText), so these screens match the rest of the app. Announcement "created" times now follow the configured time zone. The theme and density pickers are toggle button groups (`aria-pressed`) instead of radio groups.
- fe5dedc: Slim the account menu to a single column: Settings, Help (Open the tour, Documentation), About and Sign out. Profile, Notification preferences and Appearance are reached through Settings (the menu header still links your profile). The tour chapters are listed in the tour panel instead of the menu, and the lightbulb and tooltip legend moved to Settings > Appearance > Tips, next to "Show tips again".
- fe5dedc: Lists, links, buttons and settings pages look and read the same everywhere:

  - Lists have the same columns in the same order, one pencil and one red bin, "Any status" in filters, "Search incidents" in search boxes and a count above the list. A list that is all a page shows has no card around it.
  - Links are blue and underlined. No text is smaller than 12px.
  - Settings pages end with one "Save changes" button, off until something changed.
  - The environment switch in the top bar shows only on pages where it changes something.

- fe5dedc: A table filter can be a searchable list (`kind: "search"`), and a disabled filter shows its reason next to it. A `FactList` with a wide label column puts the label above its value on a phone. The result diff compares two runs in one sentence. While a tip banner is visible, the light bulbs of single tips stay away. Links inside the app no longer carry the "opens in a new tab" icon.

  BREAKING CHANGES:

  - `Pagination` requires `noun`, so a total never reads "3 items".
  - `TimingChange` is no longer exported, and `diffResultEnvelopes` returns no `timings`.

- fe5dedc: A link can no longer put its own words on the sign-in error page. `redirectToAuthError` sends only a fixed code in the address. The message travels in a cookie that lives for one minute, and the page shows it once.

  - Somebody who signs in with GitHub for the first time while registration is off now sees the error page instead of raw JSON.
  - Sign up, setup and every other form with a new password mark the missing password rules on the first attempt, also when another field is empty.

  BREAKING CHANGES:

  - `buildAuthErrorUrl` and `encodeAuthError` are gone from `@checkstack/auth-backend-api`. Return `redirectToAuthError({ message })` instead. If you copy it into another response, copy its `Set-Cookie` header too.

- fe5dedc: One create verb per flow: the button that opens a create and the dialog it opens say "New <thing>" or "Add <thing>"; "Create" is only the submit. A list's empty state carries the one create button.
- fe5dedc: A page load sends each read once. The runtime config is fetched once, plugin-client reads no longer take the abort signal (so the app's remount does not cancel and repeat them), and the account menu caches its account lookup.
- fe5dedc: Sign-in changes apply at once (each update reloads sign-in), so there is no separate Reload sign-in step. The reload log names the changed settings and marks newly registered strategies.
- fe5dedc: App chrome, navigation and accessibility.

  - Skip to content link, and every page has exactly one h1 (including the sign-in and onboarding screens, and an Access denied screen that replaces a whole page).
  - Sign-in, sign-up and onboarding render with minimal chrome (brand only); the header button says "Sign in".
  - No hook-order error on a deep link (RouteGuard remounts when the access API is swapped).
  - Command palette: one row per page, commands grouped under Actions, unique shortcuts, settings breadcrumbs use ">".
  - Settings search doubles as the page picker; the separate mobile picker is gone.
  - Sentence case in buttons and headings; dates use the shared formatters.

- fe5dedc: Lists name what they hold, so a search or filter without a match says "No incidents match" and offers "Clear filters" instead of claiming that there are none yet. Lists without a row no longer show a search box. A system filter that hides every incident or maintenance window can be removed from the same place, and the view switch of the on-call alerts sits above the list it changes. An SLO that no longer exists says "SLO not found".
- fe5dedc: Forms and editors say what they need and leave your data alone.

  - After a failed save every empty field says what to enter or choose, and the save bar names the first one and goes there. Before that nothing is red.
  - Opening a record no longer shows it as changed, and nothing is written until you save. This also covers records that were saved before a setting existed.
  - A field that may stay empty shows "Optional" after its label, once, in the same way everywhere.
  - Sign-in, registration, password and profile forms report a missing or wrong value in red text under the field, not in the browser's own message.

- fe5dedc: Links are blue and underlined without hovering. Status labels use `StatusBadge`, and long values wrap at a space where they can. On a phone, the incident and maintenance cards show Resolve and Complete as labeled buttons and keep Delete in the menu. Buttons that open a menu show a chevron. Run steps and test calls name their kind and status in words.
- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

- fe5dedc: Better tabs on the page of a system:

  - The closed Logs, Metrics and Traces cards say whether anything was unusual in the last 24 hours.
  - The Checks tab shows the recent runs on a phone too.
  - "New dashboard" is one click away on the Dashboards tab.
  - Team access is explained in plain words, and the button to add a team has a label.

- fe5dedc: Buttons that open a page are real links now, not a button inside a link. A keyboard stops at them once instead of twice.
- fe5dedc: 1.0 sweep of the plugin-author API (foundation packages): removes every deprecated or compatibility surface, narrows the package `exports` maps, closes Storybook gaps and brings the plugin scaffold in line with the final APIs. Call sites in the in-repo frontends and backends are updated.

  BREAKING CHANGES:

  - @checkstack/frontend-api: removed `PluginRoute.title` (the page name comes from `route.ia.label` on the `RouteSpec` in `*-common`).
  - @checkstack/frontend-api: removed `PluginRoute.standalone` (use `chrome: "none"`) and the derived `AppRoute.standalone` (read `AppRoute.chrome === "none"`), plus `AppRoute.title`.
  - @checkstack/frontend-api: removed `NavGroups`, `NavGroupName` and `legacyNavGroupToIaNode`, and the runtime mapping of a leftover `nav.group` / `nav.label` / `nav.order` to an IA node. A route without `ia` is no longer placed in the sidebar (`bun run check:ia` fails); declare `ia` on the `RouteSpec`.
  - @checkstack/frontend-api: removed the `NavEntry` type alias (use `NavPresentation`) and `isScopePaused` (use `!isRelativeTimeRange({ range })` together with your explicit pause flag).
  - @checkstack/frontend-api: `package.json` now has an `exports` map (`.` and `./package.json`); deep imports of internal files are no longer resolvable.
  - @checkstack/ui: removed the `success`, `warning` and `info` variants of `Badge` (use `StatusBadge` for a status, or the `secondary` / `outline` variants for a plain label).
  - @checkstack/ui: removed the ignored `icon` prop from `PageLayout` and `PageHeader`.
  - @checkstack/ui: removed the ignored `surface` prop from `DetailCard`, `DetailCardProps` is now plain `HTMLAttributes<HTMLDivElement>`, and removed the duplicate export `detailCardSurfaceFlat` (use `detailCardSurface`).
  - @checkstack/ui: removed `manualLowPower`, `toggleManualLowPower` and `setManualLowPower` from `usePerformance()` (use `reduceMotion` / `setReduceMotion`).
  - @checkstack/ui: `chartCardChromeClass` no longer takes an options argument; call it as `chartCardChromeClass()`.
  - @checkstack/ui: removed the `surface-2` colour token, the `--surface-2` CSS variable and the `bg-surface-2` / `surface.2` Tailwind class (use `surface`, which it always equalled).
  - @checkstack/ui: the `exports` map no longer exposes `./src/*`; only `./src/fonts.css`, `./src/themes.css`, `./src/vite-monaco`, `./src/components/CodeEditor/generateTypeDefinitions`, `./code-editor`, `./tailwind-preset` and `./package.json` resolve.
  - @checkstack/backend-api: removed `RouteOptions`, `getAggregatedFields`, `isChartMeta`, `validateRouter`, `isColorSchema`, `isHiddenSchema`, `isTemplatableSchema` and `getOptionsResolverMetadata`.
  - @checkstack/backend-api: `createMockRpcContext` is no longer exported from the package root (which pulled `bun:test` into the production entry point); import it from `@checkstack/test-utils-backend`.
  - @checkstack/backend-api, @checkstack/cache-api, @checkstack/cache-utils, @checkstack/test-utils-backend: `package.json` now has an `exports` map (`.` and `./package.json`, plus `./test-utils` on backend-api); deep imports of internal files are no longer resolvable.
  - @checkstack/common: removed `ChartMetaAnomalyEnabled` (narrow against `ChartMetaAnomalyNumeric | ChartMetaAnomalyCategorical`), `ExtractOperationType`, `InferProcedureMetadata`, `isMentionHref` (use `parseMentionHref`), `assertValidPluginId` and `isStatusKind`.

  Scaffold changes (`create-checkstack-plugin` / `@checkstack/scripts`, not breaking for existing plugins): the scaffolded contract renames `getItems` to `listItems` (paginated: `limit` default 50 max 200, `offset`), declares `meta.ai` on every procedure and throws `NOT_FOUND` as an `ORPCError`; the scaffolded frontend drops `title` and the `PageLayout` `icon`. The scaffolded standalone root now pins `@checkstack/eslint-plugin` at `^1.0.0` (was `^0.1.0`).

  Also: every exported `@checkstack/ui` component now has a Storybook story (new stories for `CardHeaderRow`, `TableFooter`, `SearchShortcutHint`, `ReferencedItems`, `SystemMultiSelect` and `TemplateInput`) and every story file carries the `autodocs` tag; the backend services guide gains a complete `coreServices` reference.

- fe5dedc: One public id schema, and one status vocabulary in the UI kit.

  Every id in a public contract input is now `ResourceIdSchema` from `@checkstack/common` (a non-empty string of at most 255 characters, `MAX_RESOURCE_ID_CHARS`). The per-package id schemas and ad-hoc `.max(200)` / `.max(255)` / `.max(300)` bounds are replaced, and a repo-wide test (`scripts/id-bounds.test.ts`) fails when any contract input accepts an unbounded id. The in-repo frontends move from the removed tone vocabulary to the status model (`StatusKind` / `StatusOrNeutral`) with unchanged visuals.

  BREAKING CHANGES:

  - @checkstack/common: removed `idSchema` and the `Id` type; use `ResourceIdSchema`.
  - @checkstack/telemetry-common: no longer re-exports `ResourceIdSchema` / `MAX_RESOURCE_ID_CHARS`; import them from `@checkstack/common`.
  - Every id input (`id`, `ids`, `*Id`, `*Ids`) is limited to 1-255 characters. Where a contract allowed up to 200 characters the limit is loosened to 255; an empty or longer id is rejected with `BAD_REQUEST`.
  - @checkstack/ui: removed `StatusPillTone`, `pillToneKind` and `StatusTone` (`ok`, `warn`, `down`, `unknown`, `info`). `StatusPill` takes `status: StatusOrNeutral` instead of `tone` (`ok` -> `up`, `warn` -> `degraded`, `down` -> `down`, `unknown` -> `nodata`, `info` -> `neutral`), and a `DataTableFacetOption` colours its pill with `status?: StatusKind`.

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
  - @checkstack/ui@2.0.0
  - @checkstack/frontend-api@1.0.0
  - @checkstack/common@1.0.0
  - @checkstack/auth-common@1.0.0
  - @checkstack/tips-common@1.0.0

## 0.20.0

### Minor Changes

- 664bcd2: Show the compact MCP endpoint in the UI. The **MCP Server** settings tab lists both the full endpoint and the compact endpoint (`?toolset=compact`), and the **Connect an AI agent** setup gives each client the right one: Claude Code keeps the full endpoint (it loads tool definitions on demand), while opencode, Codex, VS Code, Claude on the web and desktop, and other clients get the compact endpoint so connecting Checkstack does not fill their context window. Each client's setup says which toolset it uses and why. `@checkstack/auth-common` now exports the shared `mcpToolsetSchema`, `McpToolset` and `MCP_TOOLSET_PARAM`, which the MCP server uses too.

### Patch Changes

- Updated dependencies [664bcd2]
  - @checkstack/auth-common@0.21.0
  - @checkstack/catalog-common@2.10.2
  - @checkstack/healthcheck-common@1.22.1
  - @checkstack/incident-common@1.13.2
  - @checkstack/maintenance-common@1.13.2

## 0.19.0

### Minor Changes

- 4df3788: AI agents with browser tools and vision can check the dashboards they build. The new `dashboards.inspect` tool, and the applied result of `dashboards.propose`, return a text picture of the layout plus a `viewUrl`, a `signInUrl` and (for public dashboards) a `publicUrl`, with steps for checking a screenshot. The "Building dashboards" guidance now ends with that check.

  The sign-in page accepts `?returnTo=<path>` and opens that page after signing in (credential, custom-form and social sign-in). Only same-origin paths are followed. `@checkstack/auth-common` exports `AUTH_RETURN_TO_PARAM` and `signInPathReturningTo()`.

### Patch Changes

- 4df3788: `PageHeader` and `PageLayout` take an optional `leading` element that is shown
  in place of the page icon (for example a user's avatar). `PageLayout` now builds
  one header for its loading, access-denied and loaded states.

  The Profile page uses the shared `PageLayout` header (with the avatar initial in
  the `leading` slot) instead of a hand-built one, so it gets the same responsive
  layout as every other app page.

- f47e471: Reorganize the sidebar by task and give each feature a single entry.

  - The sidebar sections are now **Monitoring** (Catalog, Health Checks, SLOs, Dependency Map), **Response** (Incidents, Maintenances, Status pages, Announcements), **Telemetry** (Log / Metric / Trace Streams, Sources), **Automation & AI**, **Settings**, **Platform** (now including Satellites) and **Developer** (now including API Documentation and the Kind Registry). The separate Documentation section is gone; the external **Docs** link sits at the bottom of the sidebar.
  - **Incidents** and **Maintenances** each have ONE entry instead of a "view" and a "Manage ..." entry. The page shows the management table to users who can manage (globally or via a team grant) and the read-only overview to everyone else. **SLOs** has one entry (the dashboard), whose "Manage SLOs" link is now shown only to users who can manage SLOs. The `/incident/config`, `/maintenance/config` and `/slo/config` URLs keep working.
  - Exactly one sidebar entry is highlighted: the longest nav path matching the URL, so a feature's entry stays active on its sub-pages.
  - **Platform** and **Developer** start collapsed; the section containing the current page expands automatically, and an explicit expand/collapse is remembered per browser (new storage key, so earlier collapse choices reset once).
  - `@checkstack/frontend-api` exports `NavGroups`, `NAV_GROUP_ORDER` and `NAV_GROUPS_COLLAPSED_BY_DEFAULT`. **BREAKING CHANGE (sidebar grouping):** the old section names "Workspace", "Reliability", "Automation" and "Documentation" are no longer canonical; a third-party plugin still using them renders in its own section after the built-in ones. Switch `nav.group` to a `NavGroups` constant.

- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [f47e471]
  - @checkstack/ui@1.36.0
  - @checkstack/healthcheck-common@1.22.0
  - @checkstack/auth-common@0.20.0
  - @checkstack/frontend-api@0.20.0
  - @checkstack/catalog-common@2.10.1
  - @checkstack/automation-common@0.12.1
  - @checkstack/incident-common@1.13.1
  - @checkstack/maintenance-common@1.13.1

## 0.18.0

### Minor Changes

- 49cf0c7: Show every signed-in user how to connect their own AI agent to the MCP server.

  - New `getMcpConnectionInfo` query for any signed-in user, returning only whether the MCP server is enabled (the admin settings stay behind `getMcpOAuthSettings`). It is also an AI read tool.
  - New **Connect an AI agent** card on the Profile page, shown while the MCP server is on, with copyable setup for Claude Code, opencode, Codex, VS Code, the Claude apps and other clients. The admin **Connect a client** card on the MCP Server tab now shows the same per-client setup.
  - `CopyableValue` gains a `multiline` prop that keeps line breaks and indentation, for config files, and single-line values now wrap at spaces first (a command keeps its URL on one line) instead of breaking anywhere.
  - The "Connect an AI client over MCP" guide now covers each client, and the docs index reflects it.
  - Profile page: every section (account details, connect an AI agent, sessions) is now a plain card of the same width and header style under a page header, top-aligned so the page scrolls normally. Before, the cards had mismatched styles, and once they were taller than the screen the profile form was squashed to nothing and the top of the page could not be scrolled into view.

- 114acf5: MCP server: admin settings UI, and OAuth that works with real MCP clients (Claude Code, Claude Desktop, Cursor, the MCP SDK).

  - **Admin UI.** New **Settings -> Authentication -> MCP Server** tab (shown only with `auth.strategies.manage`, the rule that gates `getMcpOAuthSettings` / `setMcpOAuthSettings`) to enable the MCP server and Dynamic Client Registration and tune the DCR rate limit. It shows the MCP endpoint URL with a copy button, a ready-made `claude mcp add` command, and a warning while DCR is open. Saving reflects the new state without a reload. Command palette entry "MCP Server Settings".
  - **auth-common:** exports `mcpOAuthSettingsSchema`, `McpOAuthSettings`, and `MCP_OAUTH_SETTING_DESCRIPTIONS` (field help text, now shared with the persisted `ai.mcp-oauth` config schema so it cannot drift). The RPC wire shape is unchanged.
  - **OAuth discovery at the origin root.** New `RpcService.registerWellKnownHandler(handler, path)` (backend-api) serves `/.well-known/<path>` and its path-suffixed variants. auth-backend uses it for `oauth-protected-resource`, `oauth-authorization-server` and `openid-configuration`, which MCP clients fetch from the root and previously fell through to the SPA (HTML) or 404. Unmatched `/.well-known/*` paths now return a JSON 404 instead of the SPA shell. BREAKING (for custom `RpcService` implementations only, e.g. test doubles): the interface has a new required method.
  - **MCP 401 challenge.** Every unauthenticated MCP request, `initialize` included, now gets `401` with `WWW-Authenticate: Bearer resource_metadata="<BASE_URL>/.well-known/oauth-protected-resource/api/ai/mcp"`. Previously an anonymous `initialize` succeeded, and the challenge had no header, so clients could not start OAuth. BREAKING: `initialize` without a token is now refused.
  - **DCR for CLI clients.** Loopback redirect URIs (`http://127.0.0.1:<port>/callback`) without `application_type` are now accepted (`clientRegistrationDefaultApplicationType: "infer"`); they were rejected under the OIDC `web` default.
  - **Scopes.** Discovery advertises only the identity scopes and the `checkstack:read` / `checkstack:write` bundles, so clients no longer request (and the consent screen no longer lists) every access rule. Every rule id stays a valid scope.
  - **Login and consent.** The login page now resumes a pending OAuth authorization after sign-in, and the consent page uses Better Auth 1.7's signed `oauth_query` (it still sent the pre-1.7 `consent_code` and could not complete). The consent page shows the client's registered name.
  - **tools/list with the MCP SDK.** Tools whose output is not an object no longer advertise an `outputSchema` (or `structuredContent`); MCP requires object schemas and the SDK rejected the whole tool list.
  - **Disabling MCP cuts off issued tokens.** While the MCP server is disabled, OAuth bearer tokens authenticate nothing.

  State and scale: the MCP settings live in the shared `ai.mcp-oauth` config row (Postgres). Each pod derives its "MCP enabled" flag and the Better Auth plugins from that row on every auth rebuild, which already propagates cross-pod (reload notification plus the one-minute reconcile), so every pod answers the same once the reload lands. Nothing is duplicated; no new pod-local source of truth.

- 49cf0c7: The MCP server now exposes every tool the caller may use, not only reads. `tools/list` returns read, mutate and destructive tools over the `mcp` transport (plus `ai.findTools`) with cursor pagination, a humanized `title`, `annotations` (`readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`) and JSON schemas generated from each tool's zod schemas. Mutating and destructive calls apply directly (the MCP client's own approval is the consent) through the same propose and apply service chat auto mode uses, so they are audited with transport `mcp` and re-check authorization live. Invalid arguments return `isError` with the zod issues, and result text is wrapped as untrusted data. `initialize` returns `instructions` built from the shared prompt sections and the domain guidance sections, and advertises the `prompts` (AI skills) and `resources` (docs pages as `checkstack-docs://<slug>`) capabilities.

  A new `writeTools` setting (`none`, `non-destructive` or `all`, default `all`) in the `ai.mcp-oauth` settings caps what MCP clients may change; it is shown in Settings -> Authentication -> MCP Server and read by ai-backend through the new service procedure `getMcpWriteToolsPolicy`.

  BREAKING CHANGES: the MCP server is stateless. It no longer sends or requires `Mcp-Session-Id`, so clients that relied on the header being present must stop expecting it (spec-compliant clients are unaffected). Write tools are now exposed over MCP by default, so existing deployments should set **Write tools** to `none` if clients must stay read-only. `createMcpRequestHandler` takes `mutator`, `getWriteToolsPolicy` and optional `listSkills`, `docs` and `getGuidanceSections`, and no longer takes `connections`; the MCP connection registry was removed. `mcpOAuthSettingsSchema` and the `setMcpOAuthSettings` input gained a required `writeTools` field.

- 9a881b7: Add "Sessions & connected apps": every way an account is signed in (browser sessions from any sign-in method, and OAuth / MCP clients) is listed and can be revoked for real.

  - New self-service procedures `listMySessions`, `revokeMySession` and `revokeAllMyOtherSessions` (always scoped to the caller), admin procedures `listUserSessions`, `revokeUserSession` and `revokeAllUserSessions` (gated on `auth.users.manage`), and `listOAuthClients` / `deleteOAuthClient` (gated on `auth.strategies.manage`).
  - Revoking an OAuth client deletes its consent AND every access and refresh token it holds for the user, so the bearer token and the refresh grant both stop working immediately (Better Auth's `delete-consent` alone left issued tokens valid). Revoking a browser session also ends the OAuth tokens bound to it; "sign out everywhere" revokes `offline_access` grants too.
  - Revoked browser sessions are rejected on every pod even while Better Auth would still serve them from its 5 minute signed cookie cache, via a revocation marker in the shared auth cache (requires a distributed cache backend for multi-pod deployments, like the rest of the auth cache).
  - The profile page gets a "Sessions & connected apps" card, the Users & Roles table a per-user sessions dialog, and the MCP Server tab a "Connected clients" table.
  - The MCP Server tab can now configure the OAuth access token lifetime (default 1 hour, 5 minutes to 24 hours) and the sliding refresh token lifetime (default 30 days, 1 hour to 365 days). Existing saved settings keep the previous defaults.

  BREAKING CHANGES: `mcpOAuthSettingsSchema` (`getMcpOAuthSettings` / `setMcpOAuthSettings`) now requires `accessTokenTtlSeconds` and `refreshTokenTtlSeconds`; RPC callers of `setMcpOAuthSettings` must send both.

### Patch Changes

- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [49cf0c7]
- Updated dependencies [114acf5]
- Updated dependencies [49cf0c7]
- Updated dependencies [4a4dce4]
- Updated dependencies [9a881b7]
  - @checkstack/auth-common@0.19.0
  - @checkstack/common@0.25.0
  - @checkstack/catalog-common@2.10.0
  - @checkstack/incident-common@1.13.0
  - @checkstack/maintenance-common@1.13.0
  - @checkstack/healthcheck-common@1.21.0
  - @checkstack/automation-common@0.12.0
  - @checkstack/ui@1.35.0
  - @checkstack/frontend-api@0.19.2

## 0.17.0

### Minor Changes

- adeafe0: Remove friction from the automation editor.

  - **Pickers instead of typed ids.** Every automation config field that holds a system, incident, maintenance, user, health-check configuration or dependency id (24 fields across incident, maintenance, health-check, dependency, catalog, notification and the built-in notify action) now renders as a searchable picker. Owning frontends contribute the resolvers through the new `AutomationOptionsResolverSlot` (`@checkstack/automation-common`), and each `*-common` exports its resolver name (e.g. `CATALOG_SYSTEM_OPTIONS_RESOLVER`). The automation editor imports no domain plugin.
  - **Pick or template.** In templating forms, resolver fields have a **Use a template** switch for values such as `{{ trigger.payload.systemId }}`. Templates, ids not among the options, and lists that fail to load (no permission) open in template mode, so the stored value is always visible (`PickOrTemplateField` in `@checkstack/ui`).
  - **Readable forms.** Fields without a `title` get a humanized label (`connectionId` becomes "Connection ID"), core action fields gained titles and descriptions, defaulted fields no longer show a required `*`, and the webhook action shows only the auth fields for the chosen method. `toJsonSchema` now carries config metadata onto primitive array items.
  - **Escape** in an autocomplete closes only the suggestion list. Before, it closed the surrounding sheet or dialog, and Escape's key-up reopened the list. Template inputs expose `role="combobox"` / `aria-expanded`.
  - **Save blockers in plain words**, e.g. "Add at least one trigger." or "Trigger 1: Project key: Replace the template placeholder REPLACE_PROJECT with a real value." Unfilled template placeholders now block Save and badge their card.
  - **Readable runs.** Runs are labelled with the trigger's name and their subject ("Jira Issue Lifecycle · OPS-42 · closed"), and steps with their action name and position ("Resolve Incident · Step 1 › branch 3 › step 1").
  - **Last run on the list.** `listAutomations` items carry `lastRun` (status, start, error), loaded in one `DISTINCT ON` query. The Automations list shows it, so failing automations stand out, and triggers show their display names.
  - **Run now** opens a dialog: choose the trigger and edit the event payload, pre-filled from that trigger's most recent run or a skeleton from its payload schema. Before, it always ran with an empty payload.

### Patch Changes

- b946952: Remediate fixable dependency vulnerabilities and two CodeQL findings.

  - Bump `better-auth` and `@better-auth/*` to the 1.7.x line containing the fix for GHSA-r4xp-prcw-77qf, plus `react-router`, `hono`, `fast-xml-parser`, `tar` (v8), `happy-dom` (v21) and `minimatch` (v11). New or raised security overrides: `cross-spawn`, `glob`, `ws`, `minimatch`.
  - Better Auth 1.7.3+ reverted the 1.7.0-1.7.2 account `issuer` schema. `auth-backend` migration `0013` follows the upstream upgrade guide: it drops the `(issuer, account_id)` unique index, makes `issuer` nullable (kept for rolling-deploy safety), and adds a `(provider_id, account_id)` unique index. No user action is needed; the migration runs automatically on startup.
  - The plugin tarball reader moved to the tar 8 `entries()` API, which also caps the decompression ratio of uploaded tarballs.
  - The OAuth `state` signing key is now derived from the deployment secret with HKDF. OAuth connect flows that are in flight during the upgrade (10 minute window) must be restarted.
  - Auth settings change detection compares the serialized settings directly instead of hashing them.

- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [e05cf0f]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
  - @checkstack/auth-common@0.18.0
  - @checkstack/catalog-common@2.9.0
  - @checkstack/ui@1.34.0
  - @checkstack/automation-common@0.11.0
  - @checkstack/incident-common@1.12.0
  - @checkstack/maintenance-common@1.12.0
  - @checkstack/healthcheck-common@1.20.0
  - @checkstack/common@0.24.1
  - @checkstack/frontend-api@0.19.1

## 0.16.4

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/ui@1.33.2

## 0.16.3

### Patch Changes

- c972254: Upgrade Better Auth to 1.7.1, adopt the OAuth Provider MCP plugin, and enforce
  shared PostgreSQL rate limits atomically. Preserve legacy OAuth tables during
  the schema migration so existing clients can be re-registered safely.
- Updated dependencies [68ef4b2]
- Updated dependencies [c972254]
  - @checkstack/ui@1.33.1
  - @checkstack/auth-common@0.17.1
  - @checkstack/catalog-common@2.8.4
  - @checkstack/healthcheck-common@1.19.3
  - @checkstack/incident-common@1.11.2
  - @checkstack/maintenance-common@1.11.2

## 0.16.2

### Patch Changes

- Updated dependencies [c83d0d1]
  - @checkstack/ui@1.33.0

## 0.16.1

### Patch Changes

- Updated dependencies [c38551f]
  - @checkstack/ui@1.32.0
  - @checkstack/frontend-api@0.19.0
  - @checkstack/catalog-common@2.8.3
  - @checkstack/healthcheck-common@1.19.2
  - @checkstack/incident-common@1.11.1
  - @checkstack/maintenance-common@1.11.1

## 0.16.0

### Minor Changes

- 88f4333: Role editor: alphabetised categories, bulk select, and role cloning

  Access-rule categories in the role dialog are now sorted alphabetically (by their
  rendered label, at both the category and the rule level) instead of following
  plugin registration order, so a category can be found by scanning rather than by
  reading the whole list.

  Each category gained **Select all** / **Clear** actions. They respect the same
  guards the individual checkboxes do - the anonymous role still cannot be granted
  rules no public endpoint uses, and a locked role stays read-only.

  Roles can be **cloned**: a new role seeded from an existing one's access rules,
  saved as a create. The dialog now takes an explicit `mode` rather than inferring
  "editing" from the presence of a role, which is what made the third state
  expressible at all.

  Adds a shared `buildClonedName` helper to `@checkstack/common` so every clone
  affordance in the product produces the same name shape.

- 56e5375: Migrate the frontend from react-router-dom v7 to react-router v8

  Resolves GHSA-qwww-vcr4-c8h2 (HIGH): React Router before 8.3.0 has an RSC-mode
  CSRF bypass that lets an action execute before the 400 response. Checkstack runs
  a client-side SPA (`<BrowserRouter>`) and does not use RSC mode, so the platform
  was not exploitable through it - but the advisory kept the dependency-graph
  security gate red on every pull request, and the fix is only available in the 8.x
  line, which the auto-remediation deliberately will not reach (it refuses major
  bumps).

  `react-router-dom` has no v8: it was folded into `react-router` in v7 and v8
  ships as `react-router` only. So this is a package swap rather than a range bump:

  - 31 packages now depend on `react-router@^8.3.0` instead of
    `react-router-dom@^7.16.0`, and 97 source files import from `react-router`.
  - The Module Federation host share, `optimizeDeps` and `dedupe` entries move to
    `react-router` (shared singleton `requiredVersion` `^8.0.0`). Remotes never
    shared the router, so the remote contract is unchanged.
  - The syncpack unified-range group tracks `react-router`, keeping the enforced
    single-range guarantee that a past four-range regression motivated.

  The API surface Checkstack uses is unchanged between v7 and v8 - `BrowserRouter`,
  `MemoryRouter`, `Routes`, `Route`, `Link`, `NavLink`, `useLocation`,
  `useNavigate`, `useParams` and `useSearchParams` are all exported by v8 with the
  same signatures - so no routing code changed beyond the import specifier. v8
  requires React >= 19.2.7, which the workspace already pins.

- 88f4333: Clarify the team-access editor and guard against locking yourself out

  Four fixes to the "Who can change this" editor and the team member picker, from
  user feedback:

  - **The "Manage" checkbox read as "manage the team".** It sets the selected
    team's grant on THIS resource, but the label plus a gear icon suggested it
    would open the team itself. It is now labelled **"Can edit"** (with no gear),
    naming its effect on the resource.
  - **The team name is now a link** to that team (`/teams?team=<id>`), which opens
    its members dialog directly. That gives "take me to the team" its own
    affordance instead of overloading the checkbox. The Teams page consumes the
    `team` query param once and then clears it.
  - **Revoking your own team's access now asks first.** A team-scoped user could
    remove (or downgrade) their own team's only edit grant and afterwards be unable
    to change the resource _or_ restore the permission. That case now shows a
    confirmation explaining the consequence. Global `auth.teams.manage` admins are
    not warned - they can always restore it. The decision is a pure, unit-tested
    `isSelfRevokingChange`.
  - **The add-member field explained.** Its placeholder ("Add a user by name or
    email") and new helper text state that it adds a NEW member from the whole
    directory rather than filtering current members, and that a user is only
    findable after their first sign-in (SSO/LDAP accounts materialise on login).

### Patch Changes

- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [88f4333]
- Updated dependencies [1deaac5]
- Updated dependencies [56e5375]
- Updated dependencies [88f4333]
  - @checkstack/common@0.24.0
  - @checkstack/healthcheck-common@1.19.1
  - @checkstack/auth-common@0.17.0
  - @checkstack/incident-common@1.11.0
  - @checkstack/maintenance-common@1.11.0
  - @checkstack/ui@1.31.0
  - @checkstack/frontend-api@0.18.0
  - @checkstack/catalog-common@2.8.2

## 0.15.0

### Minor Changes

- be74b01: Let teams that manage a resource administer its team access (delegation)

  Editing a resource's team access on the "Who can change this" editor (add/remove
  teams, toggle Manage, toggle Private) was gated on the GLOBAL `auth.teams.manage`
  rule on both the frontend and backend, so only a platform admin could do it -
  even a member of a team that already manages the resource saw the editor
  read-only.

  `writeRelation`, `removeRelation` and `setObjectPublic` now authorize per-object:
  the caller may edit a resource's team access when they can MANAGE that specific
  resource - a global `auth.teams.manage` admin, a holder of the resource's own
  `<type>.manage` rule (e.g. `catalog.system.manage`), or a member of a team that
  holds an editor/owner grant on it. A team that only reads the resource (viewer
  grant), or has no grant and no global rule, is read-only and CANNOT elevate its
  own or another team's access. The check reuses the existing ReBAC engine
  (`tupleStore.check({ action: "manage" })`), so team-only (private) resources are
  respected: a global resource-manager who is not on a granted team cannot reach a
  private resource - only a `teams.manage` admin or a granted team can. The first
  grant on an otherwise-unscoped resource still requires one of the global rules.

  A new `canManageObjectAccess` query runs the SAME authorization, and the
  `TeamAccessEditor` gates its write controls on it instead of the global rule, so
  the UI shows exactly the controls a write would accept (no frontend/backend
  drift). The backend re-checks on every write, so it remains the security
  boundary.

  BREAKING CHANGE: granting/revoking a team's access to a resource is no longer
  admin-only - it is delegated to whoever can manage that resource. If you relied
  on only `auth.teams.manage` holders being able to change resource team-access,
  note that members of a team that manages the resource can now do so too (a
  read-only team still cannot).

- be74b01: Let team members and managers see and manage their own team without a global rule

  Opening the "Who can change this" team-access modal (e.g. on a system) as a
  team manager failed with "Couldn't load team access. Retry or reopen the
  editor.", because the backend 403'd `getTeams` and denied `listObjectRelations`.
  The team-read procedures were gated on the GLOBAL `auth.teams.read` rule, which
  a team-scoped user (a per-team ReBAC grant, no global rule) does not hold - so
  managers and members were locked out of their own team, and managers who tried
  to add / remove / promote members would have been 403'd too.

  The read/metadata procedures (`getTeams`, `getTeam`, `listObjectRelations`,
  `listObjectRelationsBulk`, `listSubjectRelations`, `listTeamCreateGrants`,
  `searchUsers`, `resolveResourceNames`, `getResourceKinds`) are no longer gated
  on the global rule. Each now scopes in the handler:

  - A caller holding global `auth.teams.read` (or a trusted service) still sees
    every team.
  - Everyone else sees ONLY the team(s) they are a member or manager of.
    `getTeams` returns just those teams, `getTeam` returns `undefined` for a team
    the caller has no stake in (no existence leak), and `listObjectRelations` /
    `listObjectRelationsBulk` hide an object's team grants from a caller with no
    stake while still returning the public flag - a successful, empty response,
    never a 403.
  - `searchUsers` keeps its own guard: the directory is still searchable only by a
    global team-manager or a manager of at least one team.

  Team WRITE procedures (`updateTeam`, `addUserToTeam`, `removeUserFromTeam`,
  `addTeamManager`, `removeTeamManager`) already enforced
  `assertTeamManagementAccess` (service, global `teams.manage`, or manager of the
  specific team) and now pass the middleware so a team manager can actually manage
  their own team. Creating and deleting whole teams stays admin-only
  (`auth.teams.manage`).

  Frontend: the standalone Teams page and its nav entry are now shown to a global
  `auth.teams.read` holder OR any user who is a member/manager of at least one
  team - not unconditionally to every authenticated user, and no longer requiring
  the global rule. A user in no team (and holding no global rule) does not see it.
  This is driven by a new `isInAnyTeam` flag on the app-wide `accessRules` query
  (member OR manager, so manager-only teams count), threaded into the sidebar's
  nav-visibility model and exposed to every route's `isVisible` predicate via a
  new `isInAnyTeam` context field (`@checkstack/frontend-api`). The page
  self-scopes via the now-scoped `getTeams`, and per-team management affordances
  stay gated on managing that team.

  BREAKING CHANGE: `auth.teams.read` no longer gates the team read procedures at
  the middleware. If you relied on that rule to hide team existence from
  authenticated users, note that a user now sees the teams they belong to
  regardless; access to a specific team's data is still limited to its
  members/managers or a global-rule holder.

  Thanks to [@stuajnht](https://github.com/stuajnht) for the valuable feedback.

### Patch Changes

- be74b01: Migrate the automation surfaces onto the shared filter bar, and dedupe useDebouncedValue

  Follows the native `DataTable` facet API with the first wave of migrations.

  - `DataTableFacet` gains `kind: "select" | "pills"`. A segmented pill row is the
    right control for two or three short options a reader benefits from seeing at
    a glance, and several surfaces had independently built one - so the shared bar
    renders that variant rather than forcing every list into a dropdown. Both
    variants share one state, sentinel and URL round-trip, and the pills set
    `aria-pressed`, which two of the hand-rolled groups they replace had omitted.
  - `parsedFacetValue` reads a facet's selection back as a domain value by parsing
    it against the schema that defines it. Facet state is stringly-typed because
    it round-trips through the URL, but a server-side filter needs the narrow union
    its query input declares; parsing rather than casting means a stale link
    degrades to unconstrained instead of smuggling an unknown value into a request.
  - The automation list and run-history pages drop their hand-rolled status pill
    rows for the shared bar. Their filters now persist to the URL, so a link to
    "the failed runs of this automation" reopens filtered. The run-history table
    also gains the `surface={false}` it was missing, fixing a panel-in-panel.
  - `useDebouncedValue` had been copied verbatim into six plugin packages, each
    with a comment noting no shared version existed. All six now import the one in
    `@checkstack/ui` and the copies are deleted.

- Updated dependencies [be74b01]
- Updated dependencies [be5c907]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
- Updated dependencies [be74b01]
  - @checkstack/ui@1.30.0
  - @checkstack/healthcheck-common@1.19.0
  - @checkstack/auth-common@0.16.0
  - @checkstack/frontend-api@0.17.0
  - @checkstack/catalog-common@2.8.1
  - @checkstack/incident-common@1.10.5
  - @checkstack/maintenance-common@1.10.5

## 0.14.0

### Minor Changes

- 6c8b36b: Catalog manage tabs: per-row owner badge, de-bloated membership chips, and a
  reusable batched ownership lookup.

  - New batched auth primitive `listObjectRelationsBulk({ objectType, objectIds })`
    resolves the owning team(s) and privacy for MANY resources of one type in a
    single query (mirrors the per-object `listObjectRelations`). Backed by a new
    `RelationTupleStore.listObjectRelationsBulk`. This is the table-friendly
    counterpart any plugin can use to render an owner indicator per row without an
    N+1.
  - New `@checkstack/auth-frontend` helpers built on it: `useResourcesManagedBy`
    (batched hook, gated on `auth.teams.read`) and the compact `ResourceOwnerBadge`
    presentational pill. The catalog Groups and Environments manage tabs now show a
    per-row "owned by <team>" badge and a one-line note that these are shared,
    globally-visible objects only the owning team can rename/delete.
  - Membership chips on the Systems / Groups / Environments manage tabs collapse to
    a single count pill ("N systems") whose popover holds the members plus a
    name-sorted, searchable add list, instead of wrapping a full chip wall that
    made rows tall. Attaching/detaching a system to a group/environment is offered
    and enabled only for systems the caller can manage (matching the backend, which
    authorizes membership per `catalog.system` manage).
  - Groups and Environments manage rows gain the same per-row "Scope to team"
    quick action Systems already had, so an owner can grant a team Manage/Read on a
    group or environment straight from the table. The action is a reusable
    `ScopeToTeamAction` (any team-scoped resource type) exported from
    `@checkstack/auth-frontend`; `ScopeSystemToTeamAction` is now a thin adapter
    over it. It self-gates on `auth.teams.manage` and defers mounting its dialog
    until first use.
  - The Groups and Environments manage tabs gain row selection and a bulk-action
    bar, matching Systems: select the rows you manage, then bulk **Scope to team**
    (grant a team on many at once), bulk **Add system** (attach one system to every
    selected group/environment), or bulk **Delete**. Rows you cannot manage render
    a disabled checkbox and are excluded from "select all". The bulk scope button
    is a reusable `BulkScopeToTeamAction` exported from `@checkstack/auth-frontend`
    (the multi-select counterpart of `ScopeToTeamAction`); the systems bulk filler
    is now a thin adapter over it. Attaching a system to many environments is a
    single desired-set write, so the writes cannot race.
  - Consistency polish across the three manage tabs: all row **Edit** actions now
    use the same pencil icon (Systems previously used a different one); **Groups**
    now edit through the same dialog editor as Systems and Environments (with a
    per-row Edit action) instead of an inline name field that had no matching Edit
    button; and the Systems **Health** column keeps its state badges on one row
    (side by side) instead of wrapping a second badge onto its own line.
  - `@checkstack/ui` `DataTable` gains a per-column `truncate` option: the column
    absorbs the table's spare width and ellipsizes overflowing free-text (a long
    name/description) instead of letting one long value force the whole table to
    scroll horizontally. Cell content is vertically centered by default.

- 6c8b36b: Catalog **Groups** and **Environments** are now team-manageable. Their reads
  stay public (they are shared browse facets everyone can see), but creating,
  renaming, and deleting them is team-scoped exactly like Systems: a create
  writes an owning-team grant, and edit/delete require a per-instance manage
  grant. A team that can create Systems can also create Groups and Environments
  (and attach them to systems it manages) with no extra grant.

  New reusable platform seam `instanceAccess.create.alsoAcceptCreatorOf: string[]`:
  a create procedure can declare sibling types whose `creator` (create-capability)
  grant also authorizes the create - strictly the type-level creator grant, so it
  stays orthogonal to `create.parent` (which is instance-manage). It is backed by a
  new strict-creator auth primitive `hasCreateCapability({ objectType })` consumed
  by BOTH the create middleware and the frontend `canCreate` verdict (extended with
  an optional `alsoAcceptCreatorOf`), so the button gate and the backend can never
  drift. The boot conformance check now also verifies every `alsoAcceptCreatorOf`
  type is a real team-scoped type, and `catalog.group` / `catalog.environment` gain
  resource-name resolvers so their team grants render by name.

  BREAKING: `catalog.deleteGroup` input reshaped from a bare `string` to
  `{ id: string }` (mirrors the earlier `deleteSystem` reshape) so the per-group
  manage check can resolve the target id. `catalog.reorderGroups` stays a
  global-admin operation (it rewrites the single global sort order for all groups).
  Existing ownerless (global) groups and environments remain editable only by
  global catalog admins until re-owned; no data migration is required (team grants
  live in the auth relation store).

### Patch Changes

- 6c8b36b: Edit forms stay stable while you are typing. Previously, editing a system's
  description (and many other edit dialogs/settings pages) would reset the field
  mid-edit whenever a webhook update or realtime signal refetched the underlying
  query: the form re-seeded its local state from the fresh query result on every
  refetch. Forms now seed their local state ONCE - on the dialog's open
  transition, or once per record via a stable key - and ignore background
  refetches while you are editing.

  New shared primitive `useSeedFormOnOpen(open, onInit)` in `@checkstack/ui`
  (alongside the existing `useInitOnceForKey`) seeds a dialog form once per
  open transition, StrictMode-safe. Fixed surfaces include the catalog
  system/environment/group editors, the healthcheck platform-defaults dialog,
  the SLO / gitops-provider / telemetry-source / satellite / announcement /
  role edit dialogs, and the cache / queue / notification / secrets / anomaly /
  profile / strategies settings pages (query-seeded pages also drop their loader
  cache via `gcTime: 0` so a warm cache cannot race the one-shot seed).

- 6c8b36b: Speed up the catalog manage Systems tab and unify its per-row actions.

  - The per-row `SystemHealthCheckAssignment` no longer runs two allocation-heavy
    access hooks (`useCanAccessType` + `useResourceAccess`) plus a counts query
    PER ROW - profiling showed this as the dominant, GC-bound cost of opening the
    Systems tab. A new `CatalogSystemHealthCheckDataProvider`, folded around the
    catalog tree via `CatalogBrowseDataBoundarySlot`, resolves the gate + counts
    once for the whole visible list; the row action reads them from context (the
    heavy standalone path is only rendered on surfaces without the provider, e.g.
    the system detail page).
  - The per-row `SystemAnomalyBadge` no longer instantiates two live query
    observers (and scans up to 500-element arrays) per row. A new
    `AnomalyBadgeDataProvider`, folded around the catalog browse/manage tree via
    `CatalogBrowseDataBoundarySlot`, fetches the active + suspicious anomaly sets
    once and exposes an O(1) per-system lookup - matching the SLO / incident /
    health / dependency badges. Without the provider the badge falls back to its
    own (deduped) queries, so the system detail page is unchanged.
  - `ScopeSystemToTeamAction` and `SystemHealthCheckAssignment` now render through
    the shared `RowAction`, so a system row's action cluster looks uniform.
    `ScopeSystemToTeamAction` additionally defers mounting its Radix dialog until
    first use, so a table of rows no longer mounts an idle dialog per row.
  - `@checkstack/ui` `RowAction` gains an optional `badge` (e.g. an assigned-count
    indicator) rendered next to the icon, so a count action stays a normal
    `RowAction` instead of a bespoke button.

- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
- Updated dependencies [6c8b36b]
  - @checkstack/ui@1.29.0
  - @checkstack/auth-common@0.15.0
  - @checkstack/healthcheck-common@1.18.0
  - @checkstack/catalog-common@2.8.0
  - @checkstack/frontend-api@0.16.1
  - @checkstack/common@0.23.0
  - @checkstack/incident-common@1.10.4
  - @checkstack/maintenance-common@1.10.4

## 0.13.6

### Patch Changes

- Updated dependencies [56af572]
- Updated dependencies [56af572]
  - @checkstack/ui@1.28.2
  - @checkstack/auth-common@0.14.0
  - @checkstack/catalog-common@2.7.3
  - @checkstack/common@0.22.0
  - @checkstack/frontend-api@0.16.0
  - @checkstack/healthcheck-common@1.17.0
  - @checkstack/incident-common@1.10.3
  - @checkstack/maintenance-common@1.10.3

## 0.13.5

### Patch Changes

- Updated dependencies [6540703]
  - @checkstack/ui@1.28.1

## 0.13.4

### Patch Changes

- a74fa01: Opaque card surfaces and a heading opt-out for dialog-hosted editors:

  - `TeamAccessEditor`'s compact container now carries its own `bg-card`
    background. It was a bordered box with no background - fine inside the old
    opaque dialog, but transparent when mounted on a page with a decorative
    backdrop (the detail pages' grid bled through the content). Card-like
    containers must always declare their own opaque background.
  - `LinksEditor` gains an optional `hideTitle` prop so hosts whose own title
    already names the surface (e.g. a "Manage links" dialog) can suppress the
    built-in heading; the description still renders. Default behavior is
    unchanged.

- a74fa01: Fix the catalog manage page render storm: with many visible systems, every
  parent render (typing in the filter, any query refresh, opening a dialog)
  re-rendered every row's slot fillers - rows x fillers x auth/query hook trees

  - profiling as a GC-dominated main thread.

  - `ExtensionSlot` now renders each extension through a memoized component
    that bails out on SHALLOW slot-context equality (`slotContextEquals`,
    regression-tested): inline context objects keep working, but an unchanged
    row no longer re-runs its fillers. Call sites must keep context VALUES
    referentially stable - primitives are free, memoize arrays/objects (the
    catalog already memoizes `visibleSystemIds`).
  - `useCanAccessType`/`useSurfaceAccess` (`useTypeSurface`) now resolve the
    global rule and the authenticated gate from ONE `useAccessRules` call
    instead of two, halving the session/rules query observers each gated
    control allocates - noticeable when the gate is mounted once per row.

- Updated dependencies [4568dcc]
- Updated dependencies [a74fa01]
- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [a74fa01]
- Updated dependencies [a74fa01]
- Updated dependencies [4568dcc]
- Updated dependencies [a74fa01]
- Updated dependencies [d00e099]
  - @checkstack/ui@1.28.0
  - @checkstack/healthcheck-common@1.17.0
  - @checkstack/frontend-api@0.16.0
  - @checkstack/catalog-common@2.7.3
  - @checkstack/auth-common@0.14.0
  - @checkstack/common@0.22.0
  - @checkstack/incident-common@1.10.3
  - @checkstack/maintenance-common@1.10.3

## 0.13.3

### Patch Changes

- 5e704cd: fix(frontend): de-clutter the navbar and move Help into the user menu

  The navbar carried six tap targets (hamburger, logo, search, help, avatar +
  chevron, bell) in a bar barely wide enough for four on mobile, and the `?` icon
  sat in the right-hand rail as a peer of the notification bell and the avatar
  despite being neither a stateful indicator nor an identity control.

  - **Help moves into the user menu**, at both breakpoints, contributed by
    `tips-frontend` to `UserMenuItemsBottomSlot`. Its Documentation link is
    dropped rather than reproduced: the sidebar's Documentation group already
    renders a `Docs` external link on both the desktop rail and the mobile drawer.
    What remains ("Show tips again" plus the lightbulb/tooltip legend) are tips
    concepts that `tips-frontend` already owns, so the shell no longer needs a
    `HelpMenu` component at all - it is deleted, along with `core/frontend`'s now
    unused dependency on `@checkstack/tips-frontend`.
  - **The search trigger** is hidden below `md`; the mobile drawer already has a
    "Search..." entry that opens the same palette. It is hidden with CSS rather
    than unmounted, because `NavbarSearch` owns the palette's open state and the
    ⌘K listener that `openSearchPalette()` re-dispatches into.
  - **The user-menu chevron** and name label are dropped below `md`, and the
    trigger's horizontal padding tightens so the tap target is centred on the bare
    avatar rather than an off-centre pill.

  The mobile navbar is now hamburger, logo, avatar, bell.

  Two defects found on the way:

  - `UserMenu`'s trigger had **no accessible name**. The avatar is decorative and
    the name label is hidden on small screens, so the button was announced as just
    "button". It now carries an `aria-label`.
  - User-menu contributions were ordered by plugin load order, because the slot
    declared no metadata type and `ExtensionSlot` sorts on an optional `priority`.
    Every contributor now declares one, so the menu renders Help, appearance
    toggles, About, Logout deterministically, with Logout pinned last.

  The two user-menu slots are also collapsed into one. `UserMenuItemsSlot` had not
  been rendered by anything since navigation moved to the sidebar - its render site
  was removed and the definition left behind - so every real contribution went to
  `UserMenuItemsBottomSlot`, and a "bottom" section existed with no top section
  above it. The docs additionally described a `group`-based system for the top slot
  (canonical `Workspace` / `Reliability` / `Configuration` headers, alphabetized
  custom groups) that was never implemented: nothing read `metadata.group`. The
  surviving slot is `UserMenuItemsSlot`, ordering is expressed with `priority`, and
  the fictional grouping is gone from the docs.

  BREAKING CHANGE: `useIsMobile()` now matches `(max-width: 767px)` instead of
  `(max-width: 640px)`. It must agree with the app shell's layout breakpoint - the
  hamburger is `md:hidden` and the sidebar rail is `hidden md:flex`, so "the shell
  is in its mobile layout" means below `md`. Previously the 641-767px range
  rendered the mobile hamburger while `useIsMobile()` still reported `false`, so
  the user and notification menus opened as desktop popovers inside a mobile
  layout. Consumers outside the shell (`HealthCheckHistoryDetailPage`,
  `SloTrendChart`) now switch to their mobile presentation 128px earlier.

  BREAKING CHANGE: `UserMenuItemsBottomSlot` is removed. Contribute to
  `UserMenuItemsSlot` instead - it is now the menu's only item slot and is actually
  rendered. `UserMenuItemsMetadata` loses its never-implemented `group` key and
  gains `priority?: number`, which orders items ascending (lower first). A
  contribution registered through the type-strict `createSlotExtension` helper must
  now pass a `metadata` object; plain-object `extensions` entries may omit it and
  default to priority 0.

- Updated dependencies [5e704cd]
  - @checkstack/ui@1.27.0
  - @checkstack/frontend-api@0.15.0
  - @checkstack/catalog-common@2.7.2
  - @checkstack/healthcheck-common@1.16.2
  - @checkstack/incident-common@1.10.2
  - @checkstack/maintenance-common@1.10.2

## 0.13.2

### Patch Changes

- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [b80160a]
  - @checkstack/ui@1.26.1
  - @checkstack/auth-common@0.14.0
  - @checkstack/frontend-api@0.14.2
  - @checkstack/catalog-common@2.7.1
  - @checkstack/healthcheck-common@1.16.1
  - @checkstack/incident-common@1.10.1
  - @checkstack/maintenance-common@1.10.1

## 0.13.1

### Patch Changes

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/catalog-common@2.7.0
  - @checkstack/healthcheck-common@1.16.0
  - @checkstack/ui@1.26.0
  - @checkstack/incident-common@1.10.0
  - @checkstack/maintenance-common@1.10.0
  - @checkstack/frontend-api@0.14.1

## 0.13.0

### Minor Changes

- f93ee7a: Derive frontend authorization gates from the RPC contract instead of hand-picking
  a hook per call site. The backend contract already declares, per procedure, both
  the access rule (`access`) and how it is instance-scoped (`instanceAccess`); the
  frontend gate was a hand re-encoding of that, which is how the "global-only
  team-grant" drift shipped (nothing enforced that the hook a page chose matched
  the mode the contract declared).

  New `resolveProcedureGate` (`@checkstack/common`) reads a contract procedure's
  metadata and returns the single gate the backend will enforce - classifying
  `global` / `idParam` / `create` / `typeScoped` / post-filtered `open`, deriving
  the object type from the rule and resolving the resource id from the input via
  the contract's declared path. `parentScope` is normalized into an `idParam`/`open`
  gate on a reconstructed parent rule + the parent type (the parent grant string the
  backend checks is exactly `${resourceType}.${action}`, so no contract change was
  needed). New `accessApi.useProcedureAccess(procedure, input)`
  (`@checkstack/frontend-api` / `@checkstack/auth-frontend`) dispatches on the
  derived gate; a call site can no longer gate on the wrong thing.

  Fix a latent `create.parent` gap: the create gate's global-RBAC path only checked
  the procedure's own manage rule, so a user with GLOBAL manage on the PARENT type
  (e.g. a global system manager creating an incident/maintenance/SLO "for" a system,
  which the backend authorizes via the parent gate) was not offered the create
  affordance. The derived create gate now also ORs global manage on the parent type.

  Migrate every `useCanCreate` create-button gate (catalog systems, health checks,
  incidents, maintenance, SLOs, automations, status pages) to `useProcedureAccess`
  on the owning create procedure, which also delivers the `create.parent` fix to
  each, then remove `useCanCreate` from the `AccessApi`.

  BREAKING CHANGES: `accessApi.useCanCreate(...)` is removed from
  `@checkstack/frontend-api`. Replace it with
  `accessApi.useProcedureAccess(SomeApi.contract.createX)` - the create procedure's
  `instanceAccess.create` supplies the object type and parent gate, so no more
  hand-passed `objectType` / `parentType`. The remaining hooks (`useAccess`,
  `useCanAccessType`, `useResourceAccess`, `useRouteAccess`, `useIsAuthenticated`)
  are unchanged: they gate surfaces/rows/routes that are not tied to a single
  procedure. No gate became more restrictive; the create fix makes global
  parent-managers correctly see create controls they were wrongly denied.

  Patch-level adaptations to the `AccessApi` interface change (no behavior change of
  their own): the host app's fallback `AccessApi` stubs (`@checkstack/frontend`) and
  Storybook's mock (`@checkstack/ui`) drop `useCanCreate` and add the new
  `useProcedureAccess` / `useSurfaceAccess` members so they match the interface, and
  a `@checkstack/catalog-common` doc comment now names `useProcedureAccess` instead
  of the removed hook.

- f93ee7a: Fuse authorization into the RPC call so a frontend gate can't drift from - or be
  forgotten alongside - the procedure it guards. This is the structural endpoint of
  the contract-derived gating work: instead of pairing `client.X.useMutation()` with
  a separate `useProcedureAccess(X)`, the gate is welded to the call.

  - `useGatedMutation` / `useGatedQuery` (`@checkstack/frontend-api`): the plugin
    client's mutation/query hooks now have gate-fused variants that derive the
    authorization verdict from the SAME contract procedure and input the call uses
    and return it as `{ allowed, accessLoading }` on the result. A control cannot
    obtain `mutate` without the verdict, and a gated query stays disabled until the
    caller is authorized (no guaranteed-403 fetch). The id a mutation gates on is
    passed as `gateInput` (e.g. `{ id }`), the same id `mutate` will send.
  - `accessApi.useSurfaceAccess(procedure)` (`@checkstack/auth-frontend`): the
    coarse "can the user reach this management surface" gate, DERIVED from a
    representative procedure of the page (its access rule + object/parent type from
    the contract) instead of hand-passed `objectType`/`parentType` that can drift.
    Generalizes the hand-authored `useCanAccessType` surface gate.
  - Runtime gating-drift detector (`@checkstack/backend-api`): the auth middleware
    logs, in dev/e2e only (no-op in production), when a real user is denied a
    global-only gate - a candidate for the "shown-but-denied" drift class. A
    belt-and-suspenders net for hand-rolled/dynamic call paths the fused hooks
    don't cover.

  The automation editor is the reference surface: its create/update gates are fused
  directly into the create/update mutations, so there is no separate gate hook to
  keep in sync, and its surface gate uses `useSurfaceAccess`. The run-detail page's
  "Cancel run" control is also fused onto
  `cancelRun` - a real drift fix: it previously gated on a bare
  `useAccess(automation.manage)` (the GLOBAL rule), so a team-scoped manager with a
  grant on the automation but no global rule saw no Cancel button even though the
  `parentScope`d backend would authorize them; the fused gate derives the verdict
  from the page's `automationId`, so they now see it. A
  `checkstack/prefer-gated-mutation` lint rule (dev tooling, scoped, `warn`) nudges
  raw `.useMutation()` toward the fused variant so fusion is the default and raw
  mutations become the deliberate, greppable exception (the remaining raw automation
  mutations - per-row toggle/delete gated via `useResourceAccess`, and the
  stateless `renderTemplate` utility - carry a documented suppression).

  No behavior change for existing call sites: `useMutation` / `useQuery` /
  `useCanAccessType` are unchanged and remain for per-row arrays, non-procedure
  gates, and compound controls.

### Patch Changes

- Updated dependencies [8aae4e2]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [8aae4e2]
- Updated dependencies [f93ee7a]
  - @checkstack/healthcheck-common@1.15.0
  - @checkstack/common@0.22.0
  - @checkstack/frontend-api@0.14.0
  - @checkstack/ui@1.25.1
  - @checkstack/catalog-common@2.6.3
  - @checkstack/incident-common@1.9.0
  - @checkstack/maintenance-common@1.9.0
  - @checkstack/auth-common@0.13.0

## 0.12.0

### Minor Changes

- b218e3e: Migrate every list table to the shared `DataTable`, so columns can now be
  sorted by clicking their headers (name, status, severity, timestamps, counts,
  ...) and tables that had no search gain a global search box. Tables render on
  an opaque `bg-card` surface, fixing the previously transparent, hard-to-read
  tables (e.g. Catalog Management). Existing per-page filters, bulk selection,
  access gating, extension slots, provenance locks, row-click drawers, and
  mobile card layouts are preserved. Incident/maintenance severity and status
  sort by impact rank (most urgent first), not alphabetically. Server-paginated
  tables keep server-side ordering and do not add a misleading page-local search.

  Row action buttons are now standardized on the shared `RowActions`/`RowAction`
  primitive, so every table's edit/delete/etc. look identical (a subtle ghost
  icon button; destructive tinted red, confirmatory tinted green, never a loud
  filled button). Redundant section headings that merely echoed the page title on
  single-table pages (Incidents, Maintenances, SLO Objectives, Installed Plugins,
  Satellite Nodes) were removed. The Infrastructure Settings tab rail gained an
  accessible `Infrastructure settings` navigation label so its tab buttons stay
  distinguishable from the new sortable column-header buttons in each tab's table.

### Patch Changes

- Updated dependencies [390d9cf]
- Updated dependencies [fc64fad]
- Updated dependencies [9d30324]
- Updated dependencies [b218e3e]
  - @checkstack/healthcheck-common@1.14.0
  - @checkstack/incident-common@1.8.0
  - @checkstack/ui@1.25.0

## 0.11.3

### Patch Changes

- Updated dependencies [c55d7c6]
- Updated dependencies [c55d7c6]
- Updated dependencies [c55d7c6]
  - @checkstack/healthcheck-common@1.13.0
  - @checkstack/ui@1.24.0
  - @checkstack/common@0.21.0
  - @checkstack/auth-common@0.12.2
  - @checkstack/catalog-common@2.6.2
  - @checkstack/frontend-api@0.13.2
  - @checkstack/incident-common@1.7.2
  - @checkstack/maintenance-common@1.8.2

## 0.11.2

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/common@0.20.0
  - @checkstack/healthcheck-common@1.12.0
  - @checkstack/ui@1.23.0
  - @checkstack/auth-common@0.12.1
  - @checkstack/catalog-common@2.6.1
  - @checkstack/frontend-api@0.13.1
  - @checkstack/incident-common@1.7.1
  - @checkstack/maintenance-common@1.8.1

## 0.11.1

### Patch Changes

- 0cac684: Stop firing the authenticated-only capability RPCs (`canCreate`,
  `myManageableTypes`, `listMyAccessibleResources`) for anonymous sessions. The
  `AccessApi` capability hooks fell through to the team-derived path whenever the
  global rule was absent - including for guests, whose requests can only fail and
  spam the backend log with 401 "Authentication required" errors. The queries are
  now additionally gated on `isAuthenticated`; anonymous callers resolve from the
  global (anonymous-role) rules alone, which is also the only access they can
  hold.
- 0cac684: Redirect anonymous visitors from `/auth/profile` to the login page instead of
  rendering the profile skeleton and firing the authenticated-only
  `getCurrentUserProfile` query into a guaranteed 401. The profile query now
  only runs once a signed-in session is resolved.
- Updated dependencies [0cac684]
  - @checkstack/healthcheck-common@1.11.0

## 0.11.0

### Minor Changes

- d9f4654: Add `useManageableResources` to `@checkstack/auth-frontend` so a RLAC-aware
  resource picker no longer re-derives its filter. Given the candidate items and
  the write rule, it returns the exact list to offer - the shared "offer all when
  entitled, else filter to accessible, keep the current selection" policy
  (`selectManageable`), with `allowAllOverride` for a higher rule that authorizes
  any instance - so a picker never offers a resource the submit would reject.

  The incident, maintenance, and SLO "affected systems" pickers now use it instead
  of duplicating that logic. Capability gating of buttons/pages stays on the
  existing `accessApi` hooks + `PageLayout` (the pages consume the verdict
  compoundly, which a wrapper component cannot express).

- d9f4654: Fix team-scoped health-check management being invisible. Health-check
  configuration team grants are keyed on `healthcheck.healthcheck` (the RPC
  middleware derives the grant key from the configuration access rule's
  `resource`, and that rule is `accessPair("healthcheck", ...)`), but the frontend
  capability gate, the route `manageCapability`, and the Teams grant-name resolver
  all declared `healthcheck.configuration`. Because the two never matched, a user
  who could manage a health check via a team grant (without the global manage
  rule) saw none of the health-check management surfaces, and health-check grant
  names did not resolve in the Teams admin UI.

  `healthCheckResourceTypes.configuration` now resolves to `healthcheck.healthcheck`
  (with a regression test pinning it to the middleware's grant key), the resolver
  registers under the same type, and the create/edit/assignments routes gain the
  `manageCapability` they were missing so team-scoped health-check managers (and,
  for create/assign, system managers) can reach them. This is a non-breaking fix:
  no stored access-rule id or grant key changes.

- 0d912a3: Make the frontend fully RLAC-aware so team-scoped users see and can use exactly
  what the backend already authorises - no more, no less. Previously every nav
  entry, route, management page, create button, per-row action, and resource
  picker gated purely on a user's GLOBAL access rule, so a user whose team manages
  a system saw none of the surfaces the backend would happily let them use, and
  (where a page did render) could select systems they don't manage and only fail
  after submit.

  Platform primitives (on `AccessApi`, from `@checkstack/frontend-api`, implemented
  in `@checkstack/auth-frontend`). Each ORs the global RBAC rule with team-derived
  (ReBAC) grants, so a global-rule holder always sees everything:

  - `useCanCreate({ accessRule, objectType, parentType? })` - may the user create
    this type (global rule, a team `creator` grant, or managing a parent resource).
  - `useCanAccessType({ accessRule, objectType, parentType? })` - may the user
    reach a management SURFACE for this type at all (create capability OR managing
    any existing object of the type / its parent). Powers route guards, sidebar
    entries, and a management page's top-level `allowed`.
  - `useResourceAccess({ accessRule, objectType, resourceIds })` - a `canAccess(id)`
    predicate for per-row controls and for filtering resource pickers.

  Backed by three authenticated `auth` RPC procedures - `canCreate`,
  `myManageableTypes`, and `listMyAccessibleResources` - the frontend-facing
  mirrors of the existing S2S authorization endpoints, resolved against the
  caller's own team grants.

  Route/nav gating is now capability-aware: a route may declare
  `manageCapability: { objectType, parentType? }`; the route guard and sidebar then
  show/allow it for team-scoped users via `myManageableTypes`. Applied to the
  catalog, incident, maintenance, SLO, healthcheck, automation, and status-page
  management routes. The route guard resolves this through a single
  `useRouteAccess` hook with a constant hook count, since the guard is reconciled
  in place as the URL changes (a conditional hook there would trip the rules of
  hooks).

  Resource types are now typed, plugin-qualified constants. A new
  `resourceType(pluginMetadata, localType)` factory in `@checkstack/common` mints a
  nominal `ResourceType`, and each `*-common` package exports its constants (e.g.
  `catalogResourceTypes.system`, `incidentResourceTypes.incident`). The capability
  APIs accept `ResourceType`, so a mistyped `"catalog.system"` string now fails
  typecheck instead of silently breaking a gate.

  Resource pickers now offer only what the backend will accept:

  - Incident and maintenance "Affected Systems" pickers show only systems the user
    manages (or all with the global rule), matching the backend's requirement of
    MANAGE on every referenced system.
  - SLO creation is now system-scoped end to end: `createObjective` gains a
    `catalog.system` parent gate (managing the target system authorises creating an
    SLO for it, like incident/maintenance), and the SLO editor's system picker is
    filtered to manageable systems.
  - Catalog group and environment membership (add-to-group / add-to-environment,
    per-row and bulk) is gated on managing the system being (re)assigned.
  - The health-check assignment surface (Assignment IDE + the system-detail
    "Health Checks" action) requires MANAGE on the target system.

  Catalog membership chips only render a removable "x" for systems the user
  manages (removing a group/environment membership requires managing the system),
  and the Dependency Map only lets a user originate an edge from a system they
  manage (the source is access-checked; the target is not).

  Owning-team correctness: a parent-gated creator (team member, no global rule)
  who left the owning team unset previously created an object with no team grant -
  which they then could not edit. The `authorizeCreate` parent-gate path now
  resolves an owning team instead of silently orphaning the object (auto-assigns
  when the caller belongs to exactly one team, requires an explicit choice when
  several), and the `TeamOwnershipPicker` marks the field required and
  auto-selects the sole eligible team.

  Dependency writes are fixed to authorize on the SOURCE system. `createDependency`
  / `updateDependency` / `deleteDependency` previously used `instanceAccess:
{ idParam: "systemId" }`, which made the middleware look for a `dependency` grant
  keyed by the system id - a grant that never exists - so every team-scoped source
  manager was denied ("Access denied to resource dependency:<systemId>"). They now
  `parentScope` on `catalog.system` manage, so managing the source system
  authorises editing its dependencies (the target is not access-checked), matching
  health-check assignment.

  The backend authorization changes are limited to: the new read-only capability
  procedures (`canCreate` / `myManageableTypes` / `listMyAccessibleResources`), the
  SLO create parent gate, the `authorizeCreate` owning-team resolution, and the
  dependency source-scope fix. Everything else only aligns the UI with
  authorization the backend already enforced.

### Patch Changes

- 0d912a3: Let platform admins configure roles they belong to. The self-role guard (you
  cannot edit or delete the access rules of a role you currently have) exists to
  prevent access elevation, but a wildcard (`*`) admin already holds every access
  rule, so there is nothing to elevate - and the guard locked them out of
  configuring roles they were automatically added to. `updateRole` and
  `deleteRole` now exempt wildcard admins, and the role editor no longer disables
  the access-rule checkboxes (or shows the self-lockout notice) for them. The
  admin role itself stays non-editable (its access is the wildcard), and system
  roles remain undeletable.
- 0d912a3: Fix a rules-of-hooks violation on initial load. The inert `defaultAuthApi`
  (registered before the auth plugin loads) had a `useSession` that returned a
  static object and called NO hooks, while the real implementation calls
  `useSessionContext()` (one hook). When the API registry swapped the default for
  the real implementation mid-load, shell components that read
  `authApi.useSession()` (via `useAccessRules` / the help menu) changed their hook
  count between renders, producing "Rendered fewer/more hooks than expected" /
  "change in the order of Hooks" errors (e.g. in `NavList` and `HelpMenu`). The
  default now reads the same `SessionProvider` context as the real one, so the
  hook signature is identical across the swap.
- Updated dependencies [52c55bf]
- Updated dependencies [0d912a3]
- Updated dependencies [a07b375]
- Updated dependencies [d9f4654]
- Updated dependencies [d9f4654]
- Updated dependencies [21e0d88]
- Updated dependencies [52c55bf]
- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [259b93c]
- Updated dependencies [d2d49cf]
- Updated dependencies [0d912a3]
- Updated dependencies [692fa18]
  - @checkstack/healthcheck-common@1.10.0
  - @checkstack/ui@1.22.0
  - @checkstack/frontend-api@0.13.0
  - @checkstack/common@0.19.0
  - @checkstack/incident-common@1.7.0
  - @checkstack/maintenance-common@1.8.0
  - @checkstack/auth-common@0.12.0
  - @checkstack/catalog-common@2.6.0

## 0.10.2

### Patch Changes

- Updated dependencies [baf9b6e]
  - @checkstack/ui@1.21.0

## 0.10.1

### Patch Changes

- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
  - @checkstack/catalog-common@2.5.0
  - @checkstack/common@0.18.0
  - @checkstack/healthcheck-common@1.9.0
  - @checkstack/ui@1.20.0
  - @checkstack/incident-common@1.6.4
  - @checkstack/maintenance-common@1.7.4
  - @checkstack/auth-common@0.11.2
  - @checkstack/frontend-api@0.12.1

## 0.10.0

### Minor Changes

- 2e20792: Serve public status pages from the lean bundle, and stop the SPA entry pulling the whole UI kit

  Public status pages used to render inside the full admin app on same-origin
  paths, so opening one booted every plugin (and its eager slot components) and the
  entire `@checkstack/ui` barrel.

  - **Lean public bundle for public paths.** New platform extension point
    `publicPathExtensionPoint` lets a plugin declare same-origin public path
    prefixes; the backend advertises them via `/api/config` and the inlined boot
    blob. The SPA entry now loads the minimal public bundle (no admin app, no
    plugin loader, no eager plugin components) for those paths, driving the slug
    from the URL. A status page no longer loads any admin frontend code.
  - **Entry no longer imports the `@checkstack/ui` barrel.** `ThemeProvider` /
    `DensityProvider` moved from `main.tsx` into each bundle's root (`App` and
    `public-app`), cutting the critical-path preload from ~280 KB to ~0.5 KB gz on
    both bundles (the barrel now loads only inside the bundle that needs it).
  - **public-app provider fix.** Added the missing `ToastProvider` (required by
    `PerformanceProvider`) so the public bundle renders standalone.
  - **Local plugins load as parallel chunks.** The bundled plugins moved from one
    eager `import.meta.glob` chunk to per-plugin lazy chunks downloaded in
    parallel. They are still registered before first render (the shell chrome
    depends on plugin-contributed APIs such as the auth plugin's `auth.api`), and
    remote plugins continue to load after first paint and register reactively.
  - **Tree-shakeable barrels.** `@checkstack/ui`, `auth-frontend`,
    `command-frontend`, `signal-frontend`, and `announcement-frontend` now declare
    `sideEffects` (CSS only), so importing one provider/hook no longer drags a
    whole package's components into the shell. `AnnouncementBanner` also lazy-loads
    its Markdown renderer, keeping ~98 KB of react-markdown out of first paint.

  BREAKING CHANGE: status-page route ids now match the `statuspage` plugin id (the
  frontend route registry requires this). URLs change: the admin builder moves from
  `/status-pages` to `/statuspage` (and `/status-pages/:id` to `/statuspage/:id`),
  and the public page moves from `/status/:slug` to `/statuspage/view/:slug`. Update
  any bookmarks or external links to published status pages.

### Patch Changes

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/frontend-api@0.12.0
  - @checkstack/ui@1.19.0
  - @checkstack/auth-common@0.11.1
  - @checkstack/catalog-common@2.4.3
  - @checkstack/healthcheck-common@1.8.1
  - @checkstack/incident-common@1.6.3
  - @checkstack/maintenance-common@1.7.3
  - @checkstack/common@0.17.0

## 0.9.1

### Patch Changes

- Updated dependencies [748dc50]
  - @checkstack/ui@1.18.0

## 0.9.0

### Minor Changes

- 8cad340: Improve form quality in auth dialogs (role, scope-to-team, create application).

  The Role and Scope-to-team dialog bodies are now wrapped in `<form onSubmit>`
  with a `type="submit"` primary button, so pressing Enter submits the dialog
  (matching the catalog System editor and Create User dialog). Mandatory fields
  carry the `Label required` affordance and native `required`, the first field of
  each dialog auto-focuses on open, and the scope-to-team Team / Access level
  selects are now associated with their labels via `htmlFor`/`id`.

  The Create Application dialog gains native `required` on the name input, a
  disabled-until-`name.trim()`-is-non-empty Create button (aligning with the
  Create User / System editor pattern), and an auto-focused name field; its body
  is wrapped in `<form onSubmit>` so Enter submits. No behavioral change to the
  underlying mutations or role/team logic.

- 8cad340: Add point-of-use coaching across the feature config pages and onboarding.

  - The deep-link registry (`@checkstack/common`'s `APP_DOC_SLUGS`) now exposes
    the core-concept docs pages (systems and groups, health checks, SLOs,
    incidents). Each is verified against the real docs content by the existing
    `docs-links.test.ts` rename guard.
  - The catalog, health-check, SLO and incident config pages now carry a
    one-time, dismissable `TipBanner` with a concise orientation sentence and an
    inline "Learn more" deep-link to the matching concept page, so first-time
    visitors get oriented and returning users keep a persistent header
    subtitle plus a replayable banner. The same "Learn more" link is also added
    inside each page's existing concept `<Tip>` popover (catalog has no `<Tip>`,
    so it gains only the banner).
  - The first-run onboarding form now shows a LIVE per-criterion password
    checklist that ticks green as you type, replacing the static rules text and
    the submit-only destructive error list. The criteria live in
    `@checkstack/auth-common` (`PASSWORD_CRITERIA` / `evaluatePasswordCriteria`),
    kept in lock-step with `passwordSchema` and covered by a unit test.
  - The AI chat empty state now leads with orientation-style example prompts
    ("Explain SLOs and how they relate to health checks", "How do I add a system
    to the catalog?") alongside the existing task prompts; clicking one seeds the
    composer for editing. The prompts only appear when an AI integration is
    configured.

- 8cad340: Make data-dense tables mobile-friendly and align status colors with semantic tokens.

  - Migrated the remaining data-dense tables to the `ResponsiveTable` + `MobileCardList` dual-layout: catalog (Systems/Groups/Environments), incident config, maintenance config + system history, announcement management, notification delivery attempts, plugin manager (installed plugins + events), satellite list, automation list, healthcheck runs, OAuth applications, and the queue runtime panel. On viewports below `sm` these now render stacked cards surfacing the high-priority fields instead of an overflowing table. Genuinely narrow or runtime-diagnostic panels (cache runtime, healthcheck history, anomaly mute list) were intentionally left as plain tables.
  - Swapped hardcoded semantic status colors for design tokens (`text-warning`, `text-success`, `text-destructive`, `text-muted-foreground`) in GitOps provenance status, healthcheck editor warnings, dependency canvas node status, automation run-step status, queue runtime tone map, and script-packages settings. Chart-series literals, syntax/terminal palettes, and intentional brand accents (tips lightbulb, SLO streak flame ramp) were left untouched.
  - Extracted pure display/validation logic into sibling `.logic.ts` modules (SLO display + editor, maintenance editor + config summary, dependency display, incident sort + validation, gitops kind-registry YAML) so it can be unit-tested in isolation. These extractions are behavior-preserving.

- 8cad340: Improve sidebar navigation and information architecture:

  - Split the overloaded "Configuration" group into focused sections: "Settings"
    (Auth Settings, Teams, Secrets, Notification Settings), "Platform" (Plugins,
    GitOps, Integrations, Infrastructure), and "Developer" (Script Packages,
    Script Sandbox).
  - Unify nav active-state on a single shared `isNavRouteActive` helper so the
    sidebar rail and the shared `NavItem` both prefix-match section roots
    (child/detail routes now highlight the parent entry consistently).
  - Mark the external Docs entry with an external-link icon so it is clear which
    entries leave the app.
  - Add an "Expand all" affordance to recover from a fully-collapsed sidebar.
  - Flatten single-entry groups (e.g. Automation) into top-level items, skipping
    the redundant group header.
  - Add an in-drawer search entry to the mobile navigation (opens the Cmd+K
    palette) and auto-expand the group containing the active route when the
    drawer opens.

### Patch Changes

- 8cad340: Fix accessibility labeling defects on status-page and auth forms.

  Radix `SelectTrigger` renders a `combobox` whose accessible name comes from
  `aria-label`/`aria-labelledby`, not from its `SelectValue` placeholder child, so
  screen readers previously announced several comboboxes as unnamed. Every such
  trigger in the status-page builder (system, heading level, group, visibility) and
  in the auth team/scope/ownership/resource-grant pickers now carries an
  `aria-label` matching its visible intent.

  Form labels that were rendered as detached `<label>`/`<Label>` elements (no
  `htmlFor`/`id` pairing) are now associated with their inputs, so clicking a label
  focuses its field and assistive tech announces the field name. This covers the
  "Create Application" dialog (Name, Description) in auth, and the status-page
  builder fields (Title, Slug, Brand color, Logo URL, uptime Days, event-feed max
  updates / max age). No visual or behavioral change beyond the added accessible
  names and label associations.

- 8cad340: Design-system rework: a premium, consistent UI language across the platform.

  Foundation (`@checkstack/ui` + the shared Tailwind preset):

  - A token system wired into the shared preset so it generates app-wide: a
    surface elevation ramp (`surface` / `surface-2` / `surface-inset`), the
    aurora gradient stops, a colorblind-safe `status` triad, and `grid-line`.
  - A density model (`comfortable` / `compact`) via `--d-*` vars + `DensityProvider`
    / `useDensity`, with a user-menu density toggle, plus the polished
    skeleton / empty / error state set.
  - Honest, token-driven chart primitives (`TimeSeriesChart`, `Sparkline`,
    `RadialGauge` / aurora hero, `RequestWaterfall`, `UptimeRibbon`).
  - A signature aurora moment per page: `PageHeader` paints its icon strokes with
    the aurora gradient and adds a hairline; `Card` gains soft layered depth.

  Shell + surfaces:

  - The app shell adopts the elevation ramp (header `surface-2`, sidebar
    `surface`, content on the ambient base).
  - The system-health dashboard, health-check latency / single-run views, and the
    SLO dashboard are reskinned onto the primitives (aurora confidence gauge,
    honest p50/p95 latency, request waterfall, number-led status cards).

  App-wide adoption + premium rework:

  - Every plugin frontend adopts the tokens, status triad, density, and elevation.
  - The highest-impact surfaces in each plugin are then redesigned to a premium
    bar: real depth, number-led hierarchy, multi-encoded status (pill + dot +
    accent stripe), and refined list/table density. Several plugins extract pure
    tone/label/format logic into unit-tested modules.

  Alerts:

  - Every alert/callout is unified onto a single premium `Alert` (depth surface +
    status-accent stripe + toned icon chip, variant-driven).

  BREAKING CHANGE: the duplicate `InfoBanner` component (and its sub-components)
  is removed; use `Alert` instead - it is a drop-in replacement with the same
  variants and composable parts.

- 8cad340: Gate three feature-module animations behind the low-power performance tier so
  they respect `.claude/rules/performance.md`. The SLO streak flame
  (`StreakCounter`) and ongoing-downtime dot (`DowntimeTimeline`) no longer
  `animate-pulse`, and the auth "Reload Authentication" refresh icon
  (`StrategiesTab`) no longer `animate-spin`, when `usePerformance().isLowPower`
  is true. The icons render statically in that case; high-power devices are
  unchanged.
- 8cad340: fix: make data tables responsive on narrow viewports

  The users, teams, and roles management tables (auth-frontend), the automation
  run-history table (automation-frontend), and the integration provider
  connections table (integration-frontend) previously overflowed horizontally on
  phone-width (~375px) viewports. Each now uses the `ResponsiveTable` +
  `MobileCardList` dual-layout primitive from `@checkstack/ui`: the existing table
  renders unchanged on `sm` and up, with a stacked per-row card surfacing the key
  fields and action buttons below `sm`. Shared per-row rendering (role checkboxes,
  team/role/connection action buttons, connection status) was lifted into small
  local components so both layouts stay in sync.

- 8cad340: Adopt the canonical `toastError` helper from `@checkstack/ui` for error toasts.

  Error toasts that previously called `toast.error(extractErrorMessage(error, "Failed to X"))`
  (or interpolated `Failed to X: ${extractErrorMessage(error)}` strings) now use
  `toastError(toast, "Failed to X", error)`. This centralizes the
  "Failed to <action>: <message>" voice and applies the shared 100-character
  truncation. Error toasts that did not previously prefix the action now gain the
  canonical prefix; success toasts and terse validation one-liners are unchanged.

- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/ui@1.17.0
  - @checkstack/healthcheck-common@1.8.0
  - @checkstack/common@0.17.0
  - @checkstack/auth-common@0.11.0
  - @checkstack/frontend-api@0.11.1
  - @checkstack/catalog-common@2.4.2
  - @checkstack/incident-common@1.6.2
  - @checkstack/maintenance-common@1.7.2

## 0.8.1

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/frontend-api@0.11.0
  - @checkstack/catalog-common@2.4.1
  - @checkstack/healthcheck-common@1.7.1
  - @checkstack/incident-common@1.6.1
  - @checkstack/maintenance-common@1.7.1
  - @checkstack/ui@1.16.2

## 0.8.0

### Minor Changes

- d2077bd: Platform-wide team-scoped access control on a unified relation-tuple store.

  Admins can scope any resource to teams, and the **platform** (not each plugin)
  enforces it. A plugin opts in declaratively by adding `instanceAccess` to a
  procedure's contract; the auth middleware does the rest, so enforcement is
  consistent across catalog, health checks, incidents, maintenances, SLOs,
  automations, and the dependency map, and any third-party plugin gets it for free.

  Core model:

  - **Teams are optional.** A resource with no team grants behaves exactly as
    before.
  - **Team grants are additive and restrict who can CHANGE a resource, not who can
    SEE it.** Granting a team `Manage` lets its members view and change the
    resource; `Read-only` lets them view it. Either level grants access to team
    members **even when they lack the global permission**, and granting never
    removes read from anyone who already had it (e.g. a public status page stays
    readable). Privacy is a separate, explicit opt-in via the **Private** toggle,
    which removes the global read path so only the resource's teams can see it.
  - **Ownership at creation.** Create forms expose an **Owning team** picker. A
    non-admin can create a resource for a team they belong to that holds a
    create-capability grant for that type; the new resource is auto-granted to that
    team. Incidents and maintenances are **parent-gated**: anyone who can manage a
    system may open incidents/maintenances for it, no separate grant needed.
  - **Meaningful authorization errors.** A caller with neither the global rule nor
    any team grant for a resource type gets a `403` with a structured body instead
    of a silently-empty `200`. Anonymous callers on public endpoints are never
    `403`'d, so status pages keep rendering.

  Unified relation-tuple store:

  - The previously separate access primitives (`resource_team_access.canRead` /
    `.canManage`, ownership, `resource_access_settings.teamOnly`, and
    `resource_create_grant`) are collapsed onto ONE
    `relation_tuple(object, relation, subject)` store: "a team has
    `viewer`/`editor`/`owner` on an object, or `creator` on a type". Privacy is an
    explicit **`private` marker** tuple — its **presence** closes the global read
    path (team grants only), its **absence** is the readable-by-default state, so a
    private resource with zero grants is correctly inaccessible to everyone rather
    than silently globalized. The access decision is a pure, unit-tested function.
  - The auth API is generic: `writeRelation` / `removeRelation` / `setObjectPublic`
    / `listObjectRelations` / `listSubjectRelations` / `setCreateGrant` /
    `listTeamCreateGrants` (user-facing) and `check` / `listAccessibleObjectIds` /
    `hasAnyTypeGrant` / `authorizeCreate` / `setOwner` / `deleteObjectRelations`
    (service-to-service). Migration `0008` backfills tuples from the legacy tables
    and drops them.

  Explicit per-procedure scoping:

  - Access rules (`access()` / `accessPair()`) define only the rule (id, level,
    defaults); every procedure declares its own `instanceAccess`. This removes a
    "loaded gun" default that silently applied a shared `idParam` to any procedure
    which forgot its own override.
  - Modes: `idParam` (single-resource pre-check, fails **closed** if the id does
    not resolve), `listKey` / `recordKey` (post-filter a list/record to the
    accessible subset), `create` (authorize creation + write the owning-team
    grant), `parentScope` (scope by read/manage access to a PARENT type,
    cross-plugin single-hop: "you may see incidents/maintenances/SLOs/health for
    system S iff you may see S"), and `global: true` (the honest "intentionally not
    team-scoped" opt-out). A boot-time validator **rejects** any procedure gated on
    a team-scopable resource type that declares no `instanceAccess`, turning the
    previous fail-open into a boot error.

  Teams administration:

  - **Team managers** manage their own team's members and managers without the
    global `auth.teams.manage` rule; creating, deleting, and granting a team access
    remain admin-only.
  - A **standalone Teams page** (gated on `auth.teams.read`) lets managers reach
    team administration without the admin Auth Settings page; members are added via
    a debounced directory picker.
  - A **cross-plugin `ResourceResolverRegistry`** lets owning plugins register a
    name/search resolver for their resource types, so the Teams page lists a team's
    grants **by name** (grouped by type) and offers a resource picker — an admin can
    change a grant's level, revoke it, or add one, without auth depending on every
    plugin. Resolvers shipped for catalog systems, health-check configurations,
    incidents, maintenances, SLO objectives, and automations.

  Frontend:

  - The resource-side editor is **"Who can change this"** (one Manage checkbox per
    team; unticked = read-only), with an always-visible **Private** toggle
    (disabled until a team that can Manage exists, so a resource can't be stranded).
  - `TeamOwnershipPicker` explains _why_ there's nothing to pick (not a member of
    any team, or none of your teams manage the selected parent) instead of a bare
    "global resource" line.
  - Read-only **"who can change this"** indicators on resource detail pages expand
    to the actual people by name; bulk + per-row **Scope to team** actions in the
    catalog systems list; and the team-access copy spells out that grants are
    additive and that Read-only grants view (not change) even without the global
    permission.

  Security hardening:

  - Child deletes in catalog (`removeSystemContact` / `removeSystemLink`) are scoped
    to both the child id and its parent `systemId`, closing a cross-system IDOR for
    team-scoped managers.
  - `searchUsers` is restricted to team administrators, closing a directory/email
    enumeration path opened by the default `auth.teams.read` rule.
  - Grant setters reject unregistered resource types.

  BREAKING CHANGES (beta; shipped as minor bumps):

  - `access()` and `accessPair()` no longer accept `idParam` / `listKey` /
    `recordKey`; move instance config to the procedure's `instanceAccess`.
  - Boot fails if a procedure gated on a team-scopable resource type omits
    `instanceAccess`. Declare a scoping mode or `instanceAccess: { global: true }`.
  - The `AuthService` interface is reshaped: `check`, `listAccessibleObjectIds`,
    `hasAnyTypeGrant`, `authorizeCreate` (returns `isPrivate`), `setOwner`
    (`isPrivate`), and `deleteObjectRelations`. Custom `AuthService` implementations
    and mocks must update.
  - The auth RPC contract's per-concept resource-access endpoints are replaced by
    the generic tuple API above; external callers of the old
    `getResourceTeamAccess` / `setResourceTeamAccess` / `setResourceAccessSettings`
    / `grantResourceCreate` / etc. must move to the new procedures.
  - Several contract inputs changed from a bare `string` to an object so the
    middleware can resolve the resource id: catalog `deleteSystem` (`{ id }`),
    `removeSystemContact` / `removeSystemLink` (`{ id, systemId }`); health-check
    `deleteConfiguration` / `pauseConfiguration` / `resumeConfiguration` (`{ id }`).
    All in-tree callers are updated.
  - List/record endpoints that relied on returning an empty `200` to signal "no
    access" now return a `403` for categorically-unauthorized principals.
  - The mis-keyed bulk endpoints `getBulkIncidentsForSystems`,
    `getBulkMaintenancesForSystems`, and `getBulkObjectivesForSystems` no longer
    post-filter their (systemId-keyed) result; access is already gated by
    `catalog.system` upstream.
  - Team membership/manager mutations (`addUserToTeam`, `removeUserFromTeam`,
    `addTeamManager`, `removeTeamManager`) now require `auth.teams.read` instead of
    `auth.teams.manage` at the contract level (broadened to per-team managers).
  - The `resource_team_access`, `resource_access_settings`, and
    `resource_create_grant` tables are dropped (data backfilled into
    `relation_tuple` by migration `0008`). A previously inconsistent "team-only with
    zero grants" resource is now correctly inaccessible to global-access holders.

### Patch Changes

- Updated dependencies [551eaa9]
- Updated dependencies [d2077bd]
- Updated dependencies [551eaa9]
- Updated dependencies [9ab73c5]
- Updated dependencies [5c6393f]
  - @checkstack/healthcheck-common@1.7.0
  - @checkstack/auth-common@0.10.0
  - @checkstack/common@0.16.0
  - @checkstack/catalog-common@2.4.0
  - @checkstack/incident-common@1.6.0
  - @checkstack/maintenance-common@1.7.0
  - @checkstack/ui@1.16.1
  - @checkstack/frontend-api@0.10.0

## 0.7.7

### Patch Changes

- Updated dependencies [6005271]
- Updated dependencies [4134ed9]
  - @checkstack/ui@1.16.0
  - @checkstack/auth-common@0.9.1

## 0.7.6

### Patch Changes

- Updated dependencies [ebef442]
  - @checkstack/auth-common@0.9.0

## 0.7.5

### Patch Changes

- 0626782: Guard the role editor against granting inert (and misleading) permissions to the
  anonymous role.

  RPC procedures carry two independent axes: `userType` (the hard authentication
  gate) and `access` rules (authorization). An admin can grant the anonymous role
  any access rule, but if the procedures needing that rule are `userType:
"authenticated"`/`"user"`, the grant does nothing - the auth middleware rejects
  unauthenticated callers BEFORE access rules are checked (so there is no security
  hole; the grant is simply inert). After anonymous users started seeing
  permission-gated UI, such a grant would surface as visible-but-broken controls.

  - The backend now computes, from contract metadata, the access rules an anonymous
    caller can actually use (a rule is "usable" iff at least one `public` procedure
    requires it) via `pluginManager.getAnonymousUsableAccessRuleIds()`, exposed to
    plugins through the plugin environment.
  - `auth.getAccessRules` annotates each rule with `anonymousUsable`.
  - `auth.updateRole` REFUSES to ADD a non-usable rule to the anonymous role
    (existing grants are untouched, so no configuration can be wedged). This is a
    guardrail, not an enforcement change - RPC authorization is unchanged.
  - The role editor disables non-usable rules (with an explanation) when editing
    the anonymous role.

  Verified live: `getAccessRules` reports 11 anonymous-usable vs 58 not; granting
  `incident.incident.manage` to the anonymous role returns HTTP 400 with a clear
  message.

- 56e7c75: Hide navigation, actions and links that the current user cannot use, so anonymous
  and read-only users no longer see entries that lead to "Access Denied" or to
  actions the server would reject.

  - **Sidebar**: a nav entry can now declare a dynamic `nav.isVisible({ accessRules, isAuthenticated })` predicate (in addition to the static `accessRule`). A group whose every entry is filtered out is no longer rendered. The filtering/grouping logic is extracted to a pure, unit-tested helper.
  - **Infrastructure**: its sidebar entry is shown only when the user can READ at least one contributed tab (queue, cache, …), instead of always (it previously had no static rule because tabs are contributed at runtime).
  - **Notification Settings**: hidden from anonymous users - notifications are per-user, so an anonymous visitor can't have any.
  - **Anomaly Mute / Suppress**: the "Mute" / "Mute all" controls (a per-user preference) are hidden from anonymous visitors; the "Suppress" control is gated on `anomalyAccess.feed.manage`. Both were previously always visible.
  - **Dashboard**: the "Open Catalog" actions (which open the manage-only Catalog config page) are hidden from users without `catalogAccess.system.manage`, and the "View catalog" link is gated on `catalogAccess.system.read`.
  - **Dashboard status signals**: the per-system status rows contributed by plugins (`SystemSignalsSlot`) now render as a LINK only when the user can open the target, and as plain text otherwise. `SystemSignal` gains an optional `accessRule`; the healthcheck, anomaly, and dependency fillers set it for their gated targets (check-history / assignments / dependency-map). Signals pointing at ungated pages (incident / maintenance / SLO detail) stay links.
  - **Plugin Manager**: the "Install plugin" button (which opens the install-gated page) is hidden from users with only `plugin` view access.
  - **Satellites**: the page is entirely manage-gated, but its route/sidebar entry was gated on `read`, so read-only users saw the nav item and hit "Access Denied" on click. The route and nav entry now require `satellite.manage`.

  The `@checkstack/ai-backend` bump is only the regenerated bundled docs index
  (the frontend routing guide gained the `nav.isVisible` section); no code change.

  **BREAKING (`@checkstack/frontend-api`):** the `AccessApi` interface gains a
  required `useIsAuthenticated()` method. Custom `AccessApi` implementations must
  add it (it returns `{ loading, isAuthenticated }`). The built-in auth
  implementation and the no-auth fallback already do. `NavEntry` also gains an
  optional `isVisible` predicate (purely additive).

- 56e7c75: Fix frontend access checks to use FULLY-QUALIFIED access-rule ids, and resolve
  the anonymous role on the frontend.

  Granted access-rule ids are stored fully-qualified as `{pluginId}.{ruleId}` (e.g.
  `incident.incident.read`) so two plugins defining the same short rule id never
  collide. The frontend, however, was checking the UNqualified id (`incident.read`)
  via `isAccessRuleSatisfied`, so every check failed for any user without the `*`
  (admin) grant - masked in development because dev-auth grants `*`. This silently
  broke ALL non-admin frontend gating (route guards, sidebar entries, and
  `useAccess`-based button/link gating).

  - **`@checkstack/common`**: `AccessRule` now carries a REQUIRED owning `pluginId`;
    `access()` / `accessPair()` require and stamp it; `isAccessRuleSatisfied`
    qualifies the rule (`{pluginId}.{id}`, plus the manage->read escalation) and
    matches ONLY the qualified form. There is intentionally NO unqualified fallback
    - matching a bare id would let one plugin's grant satisfy another plugin's
      identically-named rule (a cross-plugin privilege-escalation flaw). Every plugin
      that defines access rules now passes its own `pluginId`.
  - **`@checkstack/backend`**: `pluginManager.getAllAccessRules()` no longer strips
    the `pluginId` field (the rule `id` is already fully-qualified for the DB sync).
  - **Route guard** (`@checkstack/frontend` / `@checkstack/frontend-api`) now
    checks the FULL rule object (so it qualifies and escalates), not a bare id.
  - **Anonymous role on the frontend**: the `accessRules` procedure is now
    `public`, returning the configurable anonymous role's grants to unauthenticated
    callers; `useAccessRules` fetches them for guests instead of returning an empty
    set. So anonymous UI now reflects exactly what the anonymous role is allowed -
    which an admin can change (`isPublic` is only the seeded default).
  - Incident / maintenance / SLO detail routes are now read-gated (their read rule
    is an `isPublic` default, so the anonymous role holds it unless an admin
    revokes it); their dashboard status signals carry that rule and render as a
    link only when the viewer may open it.

  **BREAKING (`@checkstack/common`):** `AccessRule.pluginId` is now REQUIRED, and
  `access()` / `accessPair()` require a `pluginId` option. `isAccessRuleSatisfied`
  matches ONLY the fully-qualified `{pluginId}.{ruleId}` form - the previous
  unqualified fallback is removed, because it was a cross-plugin
  privilege-escalation flaw. Any code constructing an `AccessRule` or calling
  `access()`/`accessPair()` must supply the owning `pluginId`.

  Verified live against an anonymous caller: read pages resolve (qualified match),
  manage actions are denied, manage->read escalation and `*` still work.

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
- Updated dependencies [56e7c75]
  - @checkstack/auth-common@0.8.3
  - @checkstack/frontend-api@0.9.0
  - @checkstack/ui@1.15.1
  - @checkstack/common@0.15.0

## 0.7.4

### Patch Changes

- fb705df: Upgrade React 18 to React 19 across the platform.

  **BREAKING (runtime frontend plugins):** React is shared as a Module Federation
  singleton, so the host now provides **React 19** to every runtime plugin.
  Frontend plugins built against React 18 must be rebuilt against React 19
  (`react` / `react-dom` `^19`). The scaffold templates and the host/plugin MF
  `requiredVersion` are updated to `^19`. `react` (and now `react-dom`) are pinned
  to a single version across the workspace via syncpack so the singleton can never
  skew (react and react-dom must match exactly).

  The React 19 removed-API surface was audited - the codebase used only no-arg
  `useRef()` (now `useRef<T | undefined>(undefined)`); no `ReactDOM.render`,
  legacy context, string refs, or function-component `defaultProps`. This also
  clears the `IMPORT_IS_UNDEFINED` build warnings for `React.use` /
  `React.useOptimistic` (react-router 7 feature-detection), which React 19 exports.

  The downstream `*-frontend` packages (and `@checkstack/infrastructure-common`)
  receive only the mechanical `react` dependency bump (`patch`); the framework
  packages carrying the shared-singleton change are bumped `minor`.

- Updated dependencies [9d8961c]
- Updated dependencies [fb705df]
  - @checkstack/ui@1.15.0
  - @checkstack/frontend-api@0.8.0
  - @checkstack/auth-common@0.8.2
  - @checkstack/common@0.14.1

## 0.7.3

### Patch Changes

- Updated dependencies [ed251b6]
- Updated dependencies [968c12f]
  - @checkstack/ui@1.14.0
  - @checkstack/auth-common@0.8.2
  - @checkstack/common@0.14.1
  - @checkstack/frontend-api@0.7.2

## 0.7.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/auth-common@0.8.2
  - @checkstack/frontend-api@0.7.2
  - @checkstack/ui@1.13.2

## 0.7.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/auth-common@0.8.1
  - @checkstack/frontend-api@0.7.1
  - @checkstack/ui@1.13.1

## 0.7.0

### Minor Changes

- 9dcc848: Add the AI platform: a transport-agnostic tool spine, an OAuth Authorization Server + read-only MCP server, a propose/apply flow with audit log, a streaming in-app chat agent, per-conversation permission modes, per-integration spend caps, and user-scoped tool authorization.

  Two new packages, `@checkstack/ai-common` (the `AiTool` contract, `read`/`mutate`/`destructive` effect classification, the `ai.*` access rules, the OpenAI-compatible connection shape, and the wire contracts) and `@checkstack/ai-backend` (the tool registry, extension points, principal-to-tool resolver, shared zod-to-JSON-Schema serializer, and all transports). The OpenAI-compatible integration provider registers through the existing integration provider extension point, so its API key is stored in the Secrets Vault and configured in the generic Connections UI.

  What ships:

  - Tool spine and extension points: `aiToolExtensionPoint.registerTool` (hand-authored composite tools) and `aiToolProjectionExtensionPoint.expose` (opt-in projections of existing oRPC procedures). Authorization mirrors `autoAuthMiddleware` exactly - a tool is surfaced only when every `requiredAccessRules` entry is satisfied, so a scope-narrowed principal can only ever see fewer tools.
  - OAuth + MCP: Checkstack can act as its own OAuth 2.1 Authorization Server (authorization code + PKCE, consent screen, Dynamic Client Registration) and expose a read-only MCP server over Streamable HTTP at `/api/ai/mcp`. Off by default, enabled by the admin `ai.mcp-oauth` setting. A Bearer OAuth-token branch is added to the auth strategy; token scopes are intersected live with the bound user's access rules on every call. A shared-Postgres rate limiter throttles the DCR endpoint per client IP. `getMcpOAuthSettings` / `setMcpOAuthSettings` contracts added to `@checkstack/auth-common`. A minimal OAuth consent page (`/auth/oauth-consent`) renders the requesting client and scopes.
  - Propose/apply + audit: a transport-agnostic two-step service - `propose` re-checks authz, runs the tool's `dryRun` without mutating, and returns a single-use proposal token (the `proposed` audit row IS the token store, 10-minute TTL, atomic single-use); `apply` re-parses the server-stored payload, re-checks authz, and atomically commits. The `ai_tool_calls` audit table records every call across both transports with a SHA-256 args hash (never raw arguments) and stamps who proposed and who applied. An `ai.toolCalled` event carries metadata only.
  - In-app chat: a server-side, provider-agnostic Vercel AI SDK agent loop (OpenAI, Azure, OpenRouter, Ollama, vLLM, LM Studio, ...). The model provider is built on the backend from the integration credentials, so the API key never leaves the backend. The loop offers only resolver-allowed tools, auto-runs read tools (re-entering the live router as the logged-in user) and routes mutating / destructive tools through propose/apply. Durable conversation persistence (`ai_conversations`, `ai_messages`, owner-scoped RPCs) plus a streaming chat UI with a confirm-card component and per-integration model picker.
  - Per-conversation permission mode (Claude-Code-style approve/auto), a durable `permission_mode` column on `ai_conversations` (default `approve`). `read` always auto-runs in both modes; `mutate` inherits the mode (auto-applies server-side in `auto`, confirm-carded in `approve`); `destructive` ALWAYS requires the human `applyTool` in both modes. Security invariant (structural + tested): the mode is consulted only on the `mutate` branch, so no `(effect, mode)` pair routes a destructive tool to auto-apply.
  - Per-integration LLM spend cap (optional `spendCap` = `tokenBudget` + `windowMinutes`, default OFF). Spend is tracked in a shared-Postgres `ai_spend` ledger; enforcement is a rolling-window SUM run before each turn (HTTP 429 over budget). Per-principal tool rate-limit budgets are a rolling COUNT over `ai_tool_calls`, enforced on both transports. An absent / empty / incomplete `spendCap` is treated as "no cap" rather than rejected.
  - Full tool-call replay: `ai_messages.model_messages` (jsonb) persists the canonical AI-SDK `ResponseMessage[]` per turn and replays them verbatim on the next turn; legacy rows fall back to text-only replay.
  - Enforced no-secret-leak scrubbing: `appendMessage` runs `scrubContent` on every write, redacting credential-shaped keys and high-confidence credential values; a canary regression test asserts injected secrets are stripped. A hardening test suite asserts no secret appears in any AI-surface DTO and that handler-side authz holds when the model misbehaves.
  - Provider correctness: the chat provider uses `@ai-sdk/openai-compatible`'s `chatModel` (plain `/chat/completions`), so OpenAI-compatible gateways (OpenRouter, DeepSeek, Ollama, vLLM) no longer reject turns with `invalid_prompt`; `@ai-sdk/openai` is removed.

  BREAKING CHANGES:

  - The `AiTool` contract (`@checkstack/ai-common`) gained a `TRpc` type parameter, and both `dryRun` and `execute` now receive a USER-SCOPED `rpcClient` arg bound to the originating user. Every plugin procedure a tool calls re-enters the live router AS THAT USER, so handler-side authorization (access rules AND per-resource/team scope) is enforced exactly as a direct UI/RPC call - closing a prior privilege-escalation where tools captured a trusted service client at construction. A hand-authored tool MUST resolve its plugin client from this per-call arg and MUST NOT capture a trusted service client at factory scope. Tool factories that previously took `{ rpcClient }` should drop that parameter.
  - `AiToolProjectionExtensionPoint.expose` no longer takes a second `pluginMetadata` argument; the owning metadata lives on `input.sourcePluginMetadata`. Callers must drop the second argument.

  State and scale: conversations, messages, the audit log, proposal tokens, the rate-limit counter, and the spend ledger all live in shared Postgres, so every pod answers identically and the agent loop is resumable on any pod. The only pod-local state is the live MCP connection registry (bookkeeping, never a source of truth). Cross-pod conversation readback, the spend cap, and the tool budget are verified by env-gated two-pod integration tests.

  This is a beta minor.

- 9dcc848: Cut initial-load JS: lazy plugin contributions, a hardened lazy-by-default contribution contract, on-demand Monaco, and a lighter icon/chart load.

  - Lazy plugin route pages: each plugin's route `element` references a `React.lazy`-wrapped page rendered inside a shared `<Suspense>` boundary. Plugins still register synchronously, so nav, slots, commands, API factories, and `foreignSignals` are available on first paint. This moves ~37 route-page chunks (~600 KB) out of the entry; the entry chunk drops from ~2.4 MB to ~190 KB. Auth flow pages stay eager. The `@checkstack/scripts` scaffold template generates lazy route pages too.
  - Hardened contribution contract (BREAKING, frontend plugin contract): plugins declare contributions lazily and let the framework own code-splitting, Suspense, and per-plugin error isolation. Routes use `load: () => import("./Page").then((m) => ({ default: m.Page }))` instead of `element: <Page />` (`element` is still accepted for the rare page that must paint without a chunk fetch; provide exactly one). Slot extensions accept either an eager `component` or a lazy `load`; new `getLazyContribution` + `ExtensionComponent` exports from `@checkstack/frontend-api` render either kind. This also fixes runtime-installed plugins: `ExtensionSlot` subscribes to the plugin registry, and the API registry rebuilds when the plugin set changes (`getPlugins()` returns an immutable snapshot via `useSyncExternalStore`). A per-plugin error boundary contains a bad contribution.
  - On-demand Monaco: the `@checkstack/ui` barrel no longer pulls the `@codingame/*` / `monaco-languageclient` stack into the initial load. `CodeEditor` lazy-loads its Monaco-backed editor behind `React.lazy` + Suspense, `validateTypeScriptSources` imports the editor API via in-body `await import(...)`, and the "vscode services ready" signal moved to a Monaco-free module. The ~10 MB editor body loads only when a `CodeEditor` mounts. A `react-vendor` `manualChunks` split was added for stable vendor caching.
  - lucide-react 1.x + lighter icons/charts (BREAKING for icon consumers): lucide-react unified from three drifting ranges to `^1.17.0`. lucide v1 removed brand icons, so the GitHub/GitLab marks are vendored in `@checkstack/ui` (`GithubIcon`, `GitlabIcon`, `brandIcons`); a new `IconName` type (`LucideIconName | BrandIconName`) in `@checkstack/common` is canonical, accepted by `AuthStrategy.icon` and the card components, so data-driven brand names keep working. `DynamicIcon` no longer eagerly imports lucide's ~1600-icon map (~1 MB) - it lives in a `React.lazy` `iconRegistry` chunk fetched on first data-driven render, while statically named-imported icons tree-shake normally. The recharts-backed health-check charts (~300 KB) and the `HealthCheckSystemOverview` drawer leave the initial load.

  BREAKING CHANGES:

  - Frontend plugin contract: routes/slot contributions are lazy-by-default (`load` instead of `element`/eager elements) as described above.
  - Any external consumer importing a brand icon from `lucide-react` (e.g. `import { Github } from "lucide-react"`) must switch to the vendored `@checkstack/ui` brand icons or a custom SVG.

  This is a beta minor.

- 9dcc848: Move primary navigation into a left sidebar, and serve the user guide in-app.

  Feature navigation (a ~20-item user-menu dropdown) now lives in a persistent left sidebar (a slide-over drawer on mobile), grouped by section with the active route highlighted; the user menu keeps only account actions. A route opts into the sidebar with new `nav` metadata (`{ group, icon, label?, order?, accessRule? }`) on its registration, co-located with path + access + title. The sidebar filters entries with the same access check as page guards. `@checkstack/common` gains `isAccessRuleSatisfied` and a centralized set of in-app doc slugs (`APP_DOC_SLUGS` + `docsPath`, with a test asserting each resolves to a real docs page); `@checkstack/auth-frontend` exports `useAccessRules`.

  The backend now serves the Astro Starlight docs build same-origin at `/checkstack/*` (the same artifact deployed to GitHub Pages), so the user guide is available inside the app including for self-hosted / air-gapped installs (served verbatim, no rebuild, no link rewriting; from `CHECKSTACK_DOCS_DIST`, before the SPA catch-all, degrading gracefully when absent; the Docker image builds and ships `docs/dist`; Vite proxies `/checkstack` in dev). The "Docs" link is a shell-owned external sidebar entry under the Documentation group (book icon), opening `/checkstack/user-guide/` in a new tab; the group renders even when no plugin route contributes to it.

  BREAKING (plugin authors): `UserMenuItemsSlot` is no longer the way to add navigation - registering a top user-menu item no longer surfaces it anywhere. Add `nav` to the page's route instead. `UserMenuItemsBottomSlot` (account items) is unchanged. All bundled plugins have been migrated.

  This is a beta minor.

- 9dcc848: Align workspace dependency versions and migrate React Router to v7.

  BREAKING CHANGES (React Router v7): All frontend packages now depend on `react-router-dom@^7.16.0`. Previously the workspace declared four divergent ranges (`^6.20.0`, `^6.22.0`, `^7.1.1`, `^7.14.2`), which resolved both `react-router@6` and `react-router@7` into a single bundle. Everything is now unified on v7. The public imports the app uses (`BrowserRouter`, `Routes`, `Route`, `Link`, `NavLink`, `MemoryRouter`, `useNavigate`, `useParams`, `useSearchParams`, `useLocation`) are unchanged between v6 and v7, so no source rewrites were required - but any out-of-tree plugin still on react-router v6 should upgrade to v7 (see the React Router v6 -> v7 upgrade guide) to share the host's single router instance via the import map.

  Other unified ranges (no API change): `react` -> `^18.3.1`, the `@orpc/*` family (`contract`, `server`, `client`, `tanstack-query`, `openapi`, `zod`) -> `^1.14.4`, and `better-auth` -> `^1.6.13`.

  Removed the pre-rename `@orpc/react-query` leftover from `@checkstack/frontend-api`; its `createRouterUtils` / `RouterUtils` / `ProcedureUtils` now come from `@orpc/tanstack-query` (the package already in use).

  Stale in-range runtime deps pulled up to current published versions: `hono` `^4.12.23`, `@tanstack/react-query` (+devtools) `^5.100.14`, `date-fns` `^4.4.0`, `jose` `^6.2.3`, `tar` `^7.5.16`, `semver` `^7.8.1`, `@xyflow/react` `^12.11.0`.

### Patch Changes

- 9dcc848: Assorted bug fixes and small hardening across the platform.

  - announcement-backend: `updateAnnouncement` now invalidates the active-announcements and admin-list caches (it was missing the `invalidateAllActive` / `invalidateListAll` calls), so an edited announcement no longer stays stale up to the 45s TTL.
  - anomaly-backend: anomaly/drift state transitions (confirmations, recoveries, self-resolutions) now log at `debug` instead of info/warn - they are already surfaced via the `ANOMALY_STATE_CHANGED` signal, so logging them louder just added noise; genuine failure paths stay `warn`.
  - backend: the `/api/:pluginId/*` dispatcher now populates `requestHeaders` on the per-request RPC context, so a handler that re-enters the router as the originating user (e.g. an AI tool's user-scoped client) can forward the caller's session cookie / bearer - previously the loopback failed with "Authentication required". Guarded by a real end-to-end integration test. The HTTP server idle timeout is also raised (default 255s, configurable via `CHECKSTACK_SERVER_IDLE_TIMEOUT_SECONDS`, clamped 0-255, reset on each streamed chunk) so long AI chat SSE turns are not severed mid-stream.
  - backend: a request for an unknown plugin id (`/api/<unknown>/...`) now returns `404 Not Found` instead of `500` (and logs at warn, not error, since it is a client request) - an unknown _procedure_ on a known plugin already 404'd. The in-app docs namespace `/checkstack/*` now serves Starlight's own `404.html` with a real 404 status for a missing doc, instead of falling through to the SPA catch-all and 200-ing the app shell. Both guarded by tests.
  - automation-common: remove polynomial-time backtracking from `toShellEnvKey`'s underscore-trim (CodeQL `js/polynomial-redos`); a negative look-behind anchors the trailing run, keeping the trim linear.
  - common + script-packages-common: the pure transport-safe sandbox-policy schema (`sandboxPolicySchema` and its sub-schemas + inferred types) moved to `@checkstack/common` (the neutral base), removing two inverted deps that existed only to reach the shape; `@checkstack/backend-api` continues to re-export it. The schema is no longer exported from `@checkstack/script-packages-common`. Pure refactor, no behavior change.
  - catalog-backend: reject duplicate system names (a `CONFLICT` on create/rename, enforced by a pre-write check AND a new DB unique index on `systems.name`, migration 0004 which first resolves pre-existing duplicates by suffixing).
  - catalog-frontend: detail-page cleanups (use `<NotFound />` not `<AccessDenied />` on the not-found branch, a readable key/value metadata list via `normalizeMetadata`, runtime locale via `formatDate`); and stop the browse view re-rendering on every health report (adopt a new statuses report only when a value actually changed, via `healthStatusesEqual`, so rows stay stable and interactive).
  - healthcheck-backend: fix the daily-rollup retention step failing with an `ON CONFLICT` mismatch (SQLSTATE 42P10) after `environmentId` joined the `health_check_aggregates` unique constraint - the rollup now groups by (day, environmentId, sourceId) and uses a single exported conflict-target constant (`DAILY_AGGREGATE_CONFLICT_TARGET`) kept in lock-step with the schema by a unit test.
  - automation-frontend: the service-account picker's "Learn more" links are now absolute URLs to the deployed Astro docs site (they 404ed as in-app relative paths). The Monaco script editor double-init crash is fixed (serialized cold init, a guarded `monacoGuard` accessor, theme/type effects gated on `apiReady`).
  - auth-frontend: bound the desktop user-menu popover height (`max-h-[var(--radix-popover-content-available-height)]` + `overflow-y-auto`) so it no longer clips on short viewports, and fold the standalone `Account > Profile` item into a focusable name/email header (`profileHref` on `UserMenu`); the now-empty `Account` group no longer renders.
  - satellite-frontend: picked up via the sidebar-nav migration (account-only user menu).

  (Related UI fixes - the Monaco editor following the app theme, the `DynamicOptionsField` no-flash fix, the shared `Spinner`, GFM tables, and the user-menu popover bound - land their `@checkstack/ui` bump in the UI/perf changesets where `@checkstack/ui` is already minored.)

  This is a beta patch.

- 9dcc848: Guard component animations behind isLowPower, and add a shared inline Spinner.

  - `@checkstack/ui` shared components (`Tabs`, `ConfirmationModal`, `Accordion`, `CodeEditor` popout-button backdrop blur) now drop their `animate-*` / `backdrop-blur` classes when the device reports the low-power tier, matching `LoadingSpinner` / `Skeleton`. No public API change; normal-power rendering is unchanged.
  - A new shared inline `Spinner` (`@checkstack/ui`) renders a lucide `Loader2` whose `animate-spin` is gated internally behind `usePerformance().isLowPower`, so call sites inherit the low-power guard. Props: `size` (`sm`/`md`/`lg`), `className`, rest spread to the icon; decorative by default (`aria-hidden`), `role="status"` when given `aria-label`. The hand-rolled `Loader2` button/table spinners in `HealthCheckDrawer`, `HealthCheckRunsTable`, `IncidentEditor`, `IncidentUpdateForm`, `ProviderConnectionsPage`, `MaintenanceEditor`, `MaintenanceUpdateForm`, `UserChannelCard`, and `DynamicOptionsField` are migrated onto it.
  - Remaining unguarded `animate-*` / `animate-in` / blur classes across the auth, gitops, healthcheck, incident, integration, maintenance, and notification frontends are gated behind `usePerformance().isLowPower`, so effects degrade gracefully on low-power devices per the performance rule.

  Normal-power behavior is unchanged; low-power rendering drops the animations.

  This is a beta minor.

- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
  - @checkstack/ui@1.13.0
  - @checkstack/auth-common@0.8.0
  - @checkstack/common@0.13.0
  - @checkstack/frontend-api@0.7.0

## 0.6.7

### Patch Changes

- b995afb: Tidy the user menu: move "Script packages" and "Secrets" into the **Configuration** group (the now-empty **Administration** group is gone), and display the user-menu groups in alphabetical order instead of a hardcoded canonical order.
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
  - @checkstack/ui@1.12.0

## 0.6.6

### Patch Changes

- Updated dependencies [e2d6f25]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [4832e33]
- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
- Updated dependencies [c39ee69]
  - @checkstack/frontend-api@0.6.0
  - @checkstack/ui@1.11.0
  - @checkstack/common@0.12.0
  - @checkstack/auth-common@0.7.2

## 0.6.5

### Patch Changes

- f23f3c9: Phase 12 of the v1 polishing plan: three coordinated cleanup items that
  close out half-finished features ahead of v1.0.

  `@checkstack/incident-backend` adds focused unit-test coverage for
  `IncidentService.hasActiveIncidentWithSuppression` in
  `core/incident-backend/src/service.test.ts`. The new tests exercise the
  real query-builder logic against a programmable mock data source and
  pin down the active-only silencing contract: returns `true` only when
  an unresolved incident with `suppressNotifications=true` is associated
  with the queried `systemId`; returns `false` for resolved incidents,
  incidents with `suppressNotifications=false`, systems with no incident
  associations, and other systems' silenced incidents. No runtime
  changes; the service code was already correct end-to-end (write path
  through `IncidentEditor`, read path through the healthcheck queue
  executor and dependency notifications). A companion docs page,
  `docs/src/content/docs/architecture/alert-silencing.md`, documents the
  contract, the two read sites, and the dispatch paths silencing does
  NOT cover so users aren't surprised when an unaware channel keeps
  firing.

  `@checkstack/auth-frontend` surfaces inline role assignment inside the
  user-creation dialog so admins can pick role(s) atomically with the
  create call. `CreateUserDialog` now renders a checkbox list of
  assignable roles (those with `isAssignable !== false`); on submit,
  `UsersTab` awaits `createCredentialUser`, then immediately calls
  `updateUserRoles` with the selected role IDs. On partial failure
  (user created, role assignment failed) the UI surfaces a warning toast
  naming the recovery path rather than silently misreporting success. No
  new endpoints — reuses the existing `createCredentialUser` +
  `updateUserRoles` contract pair. A companion docs page,
  `docs/src/content/docs/architecture/users-and-teams.md`, documents the
  identity / role / team model, the two S2S endpoints
  (`checkResourceTeamAccess`, `getAccessibleResourceIds`) other plugins
  should call to honour team grants, and explicitly defers audit
  logging, CSV export, team-scoped resource-management UI, and deletion
  side-effect handling to v1.1.

  The third item — deleting the empty `core/status-frontend/` and
  `core/status-page-backend/` shells — is tooling-only and intentionally
  ships without a changeset; neither shell had a `package.json`, source
  file, or downstream importer.

- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
- Updated dependencies [f23f3c9]
  - @checkstack/common@0.11.0
  - @checkstack/frontend-api@0.5.2
  - @checkstack/ui@1.10.0
  - @checkstack/auth-common@0.7.1

## 0.6.4

### Patch Changes

- Updated dependencies [a06b899]
  - @checkstack/ui@1.9.0

## 0.6.3

### Patch Changes

- Updated dependencies [1909a61]
  - @checkstack/ui@1.8.3

## 0.6.2

### Patch Changes

- Updated dependencies [b627562]
  - @checkstack/ui@1.8.2

## 0.6.1

### Patch Changes

- Updated dependencies [9016526]
  - @checkstack/common@0.10.0
  - @checkstack/auth-common@0.7.0
  - @checkstack/frontend-api@0.5.1
  - @checkstack/ui@1.8.1

## 0.6.0

### Minor Changes

- 950d6ec: Fix mobile UserMenu items rendering at zero height, group menu items by
  section, and unstack cramped card headers on small viewports.

  - **UserMenu mobile bug**: On mobile, the user-menu Sheet rendered every
    menu item as a grid row, which combined with `flex-shrink: 1` on each
    item collapsed the buttons whose internal layout uses `display: flex`
    (the items registered with `useNavigate` rather than `<Link>`) to zero
    content height. Switched the mobile container to a flex column with
    `[&>*]:shrink-0` and added `min-h-0` so the sheet scrolls correctly
    when the list overflows.

  - **UserMenu grouping**: Slot extensions now accept an optional `group`
    field. The user menu buckets `UserMenuItemsSlot` extensions by `group`
    and renders each group under a labeled header (`Workspace`,
    `Reliability`, `Configuration`, `Documentation`, `Account`). Existing
    core plugins are tagged with the appropriate group; third-party plugins
    can pick any of these or supply their own label. Untagged extensions
    render last with no header. `UserMenuItemsBottomSlot` is unaffected.

  - **Card header responsiveness**: `CardHeaderRow` (the primitive shared by
    Incident, Maintenance, Auth, Catalog, GitOps and other config cards) now
    stacks vertically on narrow viewports and only switches to a single row
    at the `sm` breakpoint, so titles and adjacent filter controls (e.g.
    status `Select`, "Show resolved" checkbox) no longer cram together on
    mobile. Refactored the Incident and Maintenance config pages to use the
    primitive instead of a hand-rolled `flex items-center justify-between`
    row, and made their `Select` triggers full-width on mobile.

### Patch Changes

- Updated dependencies [42abfff]
- Updated dependencies [3547670]
- Updated dependencies [1ef2e79]
- Updated dependencies [aa89bc5]
- Updated dependencies [950d6ec]
- Updated dependencies [3547670]
  - @checkstack/common@0.9.0
  - @checkstack/ui@1.8.0
  - @checkstack/frontend-api@0.5.0
  - @checkstack/auth-common@0.6.6

## 0.5.33

### Patch Changes

- Updated dependencies [50e5f5f]
  - @checkstack/auth-common@0.6.5
  - @checkstack/common@0.8.0
  - @checkstack/ui@1.7.1
  - @checkstack/frontend-api@0.4.2

## 0.5.32

### Patch Changes

- 32d52c6: Fix and improve password reset flow + email branding:

  - **Fix**: password reset emails were failing with "Malformed password reset URL: missing token parameter". Better-auth puts the reset token in the URL path (`/reset-password/{token}`), not as a `?token=` query param, so the previous URL-parsing logic always failed. Now uses the `token` argument better-auth passes to `sendResetPassword` directly.
  - **UX**: the reset password page now validates the token on load via a new anonymous `validateResetToken` endpoint, so users see "Invalid Link" / "Link Expired" before typing a password rather than after submitting. Tokens are 24-char nanoid-style values (~143 bits of entropy), so exposing validity does not enable enumeration.
  - **Fix**: transactional notifications were hardcoded to `importance: "critical"`, causing password reset emails to display a misleading "CRITICAL" badge. The `sendTransactional` contract now accepts an optional `importance` field that defaults to `"info"`.
  - **Branding**: redesigned the email layout (`wrapInEmailLayout`) with a Checkstack-style engineering aesthetic — dark header with grid pattern, monospace importance badge, hardened CTA button (Outlook VML fallback + explicit text color), and force-light color scheme to prevent client auto-inversion from breaking text legibility.

- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
- Updated dependencies [32d52c6]
  - @checkstack/frontend-api@0.4.1
  - @checkstack/auth-common@0.6.4
  - @checkstack/ui@1.7.0

## 0.5.31

### Patch Changes

- Updated dependencies [208ad71]
  - @checkstack/frontend-api@0.4.0
  - @checkstack/ui@1.6.1

## 0.5.30

### Patch Changes

- Updated dependencies [8d1ef12]
- Updated dependencies [8d1ef12]
  - @checkstack/common@0.7.0
  - @checkstack/ui@1.6.0
  - @checkstack/auth-common@0.6.3
  - @checkstack/frontend-api@0.3.11

## 0.5.29

### Patch Changes

- Updated dependencies [c4e7560]
  - @checkstack/frontend-api@0.3.10
  - @checkstack/ui@1.5.1

## 0.5.28

### Patch Changes

- Updated dependencies [889dd8c]
  - @checkstack/auth-common@0.6.2

## 0.5.27

### Patch Changes

- Updated dependencies [3da7582]
  - @checkstack/ui@1.5.0

## 0.5.26

### Patch Changes

- Updated dependencies [bb1fea0]
- Updated dependencies [bb1fea0]
  - @checkstack/ui@1.4.0

## 0.5.25

### Patch Changes

- Updated dependencies [4b0934d]
  - @checkstack/ui@1.3.6

## 0.5.24

### Patch Changes

- Updated dependencies [286491a]
  - @checkstack/ui@1.3.5

## 0.5.23

### Patch Changes

- Updated dependencies [692c717]
  - @checkstack/ui@1.3.4

## 0.5.22

### Patch Changes

- Updated dependencies [594eecc]
  - @checkstack/ui@1.3.3

## 0.5.21

### Patch Changes

- Updated dependencies [0388000]
  - @checkstack/ui@1.3.2

## 0.5.20

### Patch Changes

- Updated dependencies [765b764]
  - @checkstack/ui@1.3.1

## 0.5.19

### Patch Changes

- Updated dependencies [26d8bae]
  - @checkstack/ui@1.3.0

## 0.5.18

### Patch Changes

- d1a2796: Enforce stricter code quality standards and eliminate AI slop anti-patterns.

  **New utility**

  - `extractErrorMessage(error, fallback?)` in `@checkstack/common` for consistent error extraction

  **ESLint rules**

  - `react-hooks/rules-of-hooks` and `exhaustive-deps` for hook correctness
  - `no-console` in frontend packages — forces `toast` over silent `console.error`
  - `no-restricted-syntax` banning `instanceof Error` — forces `extractErrorMessage`
  - Custom `no-eslint-disable-any` rule preventing `@typescript-eslint/no-explicit-any` circumvention

  **Refactoring**

  - Replace 141 `instanceof Error` boilerplate patterns across the codebase
  - Replace swallowed `console.error` with user-visible `toast.error()` feedback
  - Remove 15 redundant `as` type casts in IntegrationsPage and ProviderConnectionsPage
  - Consolidate 3 identical callback handlers into `handleDialogClose`
  - Fix conditional React hook call in `FormField.tsx`
  - Fix unstable useMemo deps in `Dashboard.tsx`
  - Replace `useEffect`→`setState` with derived `useMemo` in `RegisterPage.tsx`
  - Rewrite `keystore.test.ts` with typed `DrizzleMockChain` (eliminating 7 `any` suppressions)
  - Delete obvious comments in `encryption.ts` and Teams `provider.ts`

- Updated dependencies [d1a2796]
  - @checkstack/common@0.6.5
  - @checkstack/ui@1.2.1
  - @checkstack/frontend-api@0.3.9
  - @checkstack/auth-common@0.6.1

## 0.5.17

### Patch Changes

- Updated dependencies [23c80bc]
  - @checkstack/ui@1.2.0

## 0.5.16

### Patch Changes

- e01945b: Reduce excessive /api/auth/get-session requests

  - Enable better-auth's `cookieCache` on the server (5-minute TTL) so repeated session
    checks verify a signed cookie instead of querying the database. Compatible with
    horizontal scaling since validation uses the shared `BETTER_AUTH_SECRET`.

  - Introduce a `SessionProvider` React context that fetches the session exactly once
    at the top of the component tree. All 7+ components that previously called
    `useSession()` independently now read from this shared context — eliminating
    duplicate HTTP requests on every page load.

  - Remove the `useAuthClient()` hook which created per-component better-auth client
    instances via `useMemo`, causing separate nanostore atoms and independent fetches.
    All imperative usages (signIn, signUp, resetPassword, etc.) now use the singleton
    `getAuthClientLazy()` instead.

## 0.5.15

### Patch Changes

- Updated dependencies [95aa716]
  - @checkstack/ui@1.1.5

## 0.5.14

### Patch Changes

- c0c0ed2: Introduce generic "Login Flows" to allow authentication strategies to define their own interaction patterns (form, redirect, or oauth) during registration. This fixes an issue where LDAP login attempts were incorrectly routed through the standard social login flow by instead providing a dedicated credential collection form for LDAP.
- Updated dependencies [c0c0ed2]
- Updated dependencies [c0c0ed2]
- Updated dependencies [c0c0ed2]
  - @checkstack/auth-common@0.6.0
  - @checkstack/ui@1.1.4

## 0.5.13

### Patch Changes

- 67158e2: Standardize package metadata, unify AJV versions to 8.18.0, and enforce monorepo architecture rules via updated ESLint configuration. This ensures consistent package discovery and runtime dependency safety across the platform.
- Updated dependencies [67158e2]
- Updated dependencies [6c743d4]
  - @checkstack/auth-common@0.5.7
  - @checkstack/common@0.6.4
  - @checkstack/frontend-api@0.3.8
  - @checkstack/ui@1.1.3

## 0.5.12

### Patch Changes

- Updated dependencies [0603d39]
  - @checkstack/frontend-api@0.3.7
  - @checkstack/ui@1.1.2

## 0.5.11

### Patch Changes

- Updated dependencies [0ebbe56]
- Updated dependencies [a340781]
- Updated dependencies [8d2660d]
  - @checkstack/auth-common@0.5.6
  - @checkstack/common@0.6.3
  - @checkstack/ui@1.1.1
  - @checkstack/frontend-api@0.3.6

## 0.5.10

### Patch Changes

- Updated dependencies [c842373]
  - @checkstack/ui@1.1.0

## 0.5.9

### Patch Changes

- Updated dependencies [f676e11]
  - @checkstack/ui@1.0.0
  - @checkstack/common@0.6.2
  - @checkstack/auth-common@0.5.5
  - @checkstack/frontend-api@0.3.5

## 0.5.8

### Patch Changes

- Updated dependencies [e5079e1]
- Updated dependencies [9551fd7]
  - @checkstack/ui@0.5.3

## 0.5.7

### Patch Changes

- 0b9fc58: Fix workspace:\* protocol resolution in published packages

  Published packages now correctly have resolved dependency versions instead of `workspace:*` references. This is achieved by using `bun publish` which properly resolves workspace protocol references.

- Updated dependencies [0b9fc58]
  - @checkstack/auth-common@0.5.4
  - @checkstack/common@0.6.1
  - @checkstack/frontend-api@0.3.4
  - @checkstack/ui@0.5.2

## 0.5.6

### Patch Changes

- Updated dependencies [090143b]
  - @checkstack/ui@0.5.1

## 0.5.5

### Patch Changes

- 223081d: Add icon support to PageLayout and improve mobile responsiveness

  **PageLayout Icons:**

  - Added required `icon` prop to `PageLayout` and `PageHeader` components that accepts a Lucide icon component reference
  - Icons are rendered with consistent `h-6 w-6 text-primary` styling
  - Updated all page components to include appropriate icons in their headers

  **Mobile Layout Improvements:**

  - Standardized responsive padding in main app shell (`p-3` on mobile, `p-6` on desktop)
  - Added `CardHeaderRow` component for mobile-safe card headers with proper wrapping
  - Improved `DateRangeFilter` responsive behavior with vertical stacking on mobile
  - Migrated pages to use `PageLayout` for consistent responsive behavior

- Updated dependencies [223081d]
  - @checkstack/ui@0.5.0

## 0.5.4

### Patch Changes

- Updated dependencies [db1f56f]
- Updated dependencies [538e45d]
  - @checkstack/common@0.6.0
  - @checkstack/ui@0.4.1
  - @checkstack/auth-common@0.5.3
  - @checkstack/frontend-api@0.3.3

## 0.5.3

### Patch Changes

- Updated dependencies [d1324e6]
- Updated dependencies [2c0822d]
  - @checkstack/ui@0.4.0

## 0.5.2

### Patch Changes

- Updated dependencies [8a87cd4]
- Updated dependencies [8a87cd4]
  - @checkstack/auth-common@0.5.2
  - @checkstack/common@0.5.0
  - @checkstack/frontend-api@0.3.2
  - @checkstack/ui@0.3.1

## 0.5.1

### Patch Changes

- Updated dependencies [83557c7]
- Updated dependencies [83557c7]
- Updated dependencies [d316128]
- Updated dependencies [6dbfab8]
  - @checkstack/ui@0.3.0
  - @checkstack/common@0.4.0
  - @checkstack/auth-common@0.5.1
  - @checkstack/frontend-api@0.3.1

## 0.5.0

### Minor Changes

- d94121b: Add group-to-role mapping for SAML and LDAP authentication

  **Features:**

  - SAML and LDAP users can now be automatically assigned Checkstack roles based on their directory group memberships
  - Configure group mappings in the authentication strategy settings with dynamic role dropdowns
  - Managed role sync: roles configured in mappings are fully synchronized (added when user gains group, removed when user leaves group)
  - Unmanaged roles (manually assigned, not in any mapping) are preserved during sync
  - Optional default role for all users from a directory

  **Bug Fix:**

  - Fixed `x-options-resolver` not working for fields inside arrays with `.default([])` in DynamicForm schemas

### Patch Changes

- 10aa9fb: Add SAML 2.0 SSO support

  - Added new `auth-saml-backend` plugin for SAML 2.0 Single Sign-On authentication
  - Supports SP-initiated SSO with configurable IdP metadata (URL or manual configuration)
  - Uses samlify library for SAML protocol handling
  - Configurable attribute mapping for user email/name extraction
  - Automatic user creation and updates via S2S Identity API
  - Added SAML redirect handling in LoginPage for seamless SSO flow

- Updated dependencies [d94121b]
  - @checkstack/auth-common@0.5.0
  - @checkstack/ui@0.2.4

## 0.4.1

### Patch Changes

- Updated dependencies [f6464a2]
  - @checkstack/ui@0.2.3

## 0.4.0

### Minor Changes

- df6ac7b: Added onboarding flow and user profile

### Patch Changes

- Updated dependencies [df6ac7b]
  - @checkstack/auth-common@0.4.0

## 0.3.1

### Patch Changes

- Updated dependencies [4eed42d]
  - @checkstack/frontend-api@0.3.0
  - @checkstack/ui@0.2.2

## 0.3.0

### Minor Changes

- 7a23261: ## TanStack Query Integration

  Migrated all frontend components to use `usePluginClient` hook with TanStack Query integration, replacing the legacy `forPlugin()` pattern.

  ### New Features

  - **`usePluginClient` hook**: Provides type-safe access to plugin APIs with `.useQuery()` and `.useMutation()` methods
  - **Automatic request deduplication**: Multiple components requesting the same data share a single network request
  - **Built-in caching**: Configurable stale time and cache duration per query
  - **Loading/error states**: TanStack Query provides `isLoading`, `error`, `isRefetching` states automatically
  - **Background refetching**: Stale data is automatically refreshed when components mount

  ### Contract Changes

  All RPC contracts now require `operationType: "query"` or `operationType: "mutation"` metadata:

  ```typescript
  const getItems = proc()
    .meta({ operationType: "query", access: [access.read] })
    .output(z.array(itemSchema))
    .query();

  const createItem = proc()
    .meta({ operationType: "mutation", access: [access.manage] })
    .input(createItemSchema)
    .output(itemSchema)
    .mutation();
  ```

  ### Migration

  ```typescript
  // Before (forPlugin pattern)
  const api = useApi(myPluginApiRef);
  const [items, setItems] = useState<Item[]>([]);
  useEffect(() => {
    api.getItems().then(setItems);
  }, [api]);

  // After (usePluginClient pattern)
  const client = usePluginClient(MyPluginApi);
  const { data: items, isLoading } = client.getItems.useQuery({});
  ```

  ### Bug Fixes

  - Fixed `rpc.test.ts` test setup for middleware type inference
  - Fixed `SearchDialog` to use `setQuery` instead of deprecated `search` method
  - Fixed null→undefined warnings in notification and queue frontends

### Patch Changes

- Updated dependencies [7a23261]
  - @checkstack/frontend-api@0.2.0
  - @checkstack/common@0.3.0
  - @checkstack/auth-common@0.3.0
  - @checkstack/ui@0.2.1

## 0.2.0

### Minor Changes

- 9faec1f: # Unified AccessRule Terminology Refactoring

  This release completes a comprehensive terminology refactoring from "permission" to "accessRule" across the entire codebase, establishing a consistent and modern access control vocabulary.

  ## Changes

  ### Core Infrastructure (`@checkstack/common`)

  - Introduced `AccessRule` interface as the primary access control type
  - Added `accessPair()` helper for creating read/manage access rule pairs
  - Added `access()` builder for individual access rules
  - Replaced `Permission` type with `AccessRule` throughout

  ### API Changes

  - `env.registerPermissions()` → `env.registerAccessRules()`
  - `meta.permissions` → `meta.access` in RPC contracts
  - `usePermission()` → `useAccess()` in frontend hooks
  - Route `permission:` field → `accessRule:` field

  ### UI Changes

  - "Roles & Permissions" tab → "Roles & Access Rules"
  - "You don't have permission..." → "You don't have access..."
  - All permission-related UI text updated

  ### Documentation & Templates

  - Updated 18 documentation files with AccessRule terminology
  - Updated 7 scaffolding templates with `accessPair()` pattern
  - All code examples use new AccessRule API

  ## Migration Guide

  ### Backend Plugins

  ```diff
  - import { permissionList } from "./permissions";
  - env.registerPermissions(permissionList);
  + import { accessRules } from "./access";
  + env.registerAccessRules(accessRules);
  ```

  ### RPC Contracts

  ```diff
  - .meta({ userType: "user", permissions: [permissions.read.id] })
  + .meta({ userType: "user", access: [access.read] })
  ```

  ### Frontend Hooks

  ```diff
  - const canRead = accessApi.usePermission(permissions.read.id);
  + const canRead = accessApi.useAccess(access.read);
  ```

  ### Routes

  ```diff
  - permission: permissions.entityRead.id,
  + accessRule: access.read,
  ```

### Patch Changes

- 95eeec7: # Auto-login after credential registration

  Users are now automatically logged in after successful registration when using the credential (email & password) authentication strategy.

  ## Changes

  ### Backend (`@checkstack/auth-backend`)

  - Added `autoSignIn: true` to the `emailAndPassword` configuration in better-auth
  - Users no longer need to manually log in after registration; a session is created immediately upon successful sign-up

  ### Frontend (`@checkstack/auth-frontend`)

  - Updated `RegisterPage` to use full page navigation after registration to ensure the session state refreshes correctly
  - Updated `LoginPage` to use full page navigation after login to ensure fresh permissions state when switching between users

- Updated dependencies [9faec1f]
- Updated dependencies [f533141]
  - @checkstack/auth-common@0.2.0
  - @checkstack/common@0.2.0
  - @checkstack/frontend-api@0.1.0
  - @checkstack/ui@0.2.0

## 0.1.0

### Minor Changes

- 8e43507: # Teams and Resource-Level Access Control

  This release introduces a comprehensive Teams system for organizing users and controlling access to resources at a granular level.

  ## Features

  ### Team Management

  - Create, update, and delete teams with name and description
  - Add/remove users from teams
  - Designate team managers with elevated privileges
  - View team membership and manager status

  ### Resource-Level Access Control

  - Grant teams access to specific resources (systems, health checks, incidents, maintenances)
  - Configure read-only or manage permissions per team
  - Resource-level "Team Only" mode that restricts access exclusively to team members
  - Separate `resourceAccessSettings` table for resource-level settings (not per-grant)
  - Automatic cleanup of grants when teams are deleted (database cascade)

  ### Middleware Integration

  - Extended `autoAuthMiddleware` to support resource access checks
  - Single-resource pre-handler validation for detail endpoints
  - Automatic list filtering for collection endpoints
  - S2S endpoints for access verification

  ### Frontend Components

  - `TeamsTab` component for managing teams in Auth Settings
  - `TeamAccessEditor` component for assigning team access to resources
  - Resource-level "Team Only" toggle in `TeamAccessEditor`
  - Integration into System, Health Check, Incident, and Maintenance editors

  ## Breaking Changes

  ### API Response Format Changes

  List endpoints now return objects with named keys instead of arrays directly:

  ```typescript
  // Before
  const systems = await catalogApi.getSystems();

  // After
  const { systems } = await catalogApi.getSystems();
  ```

  Affected endpoints:

  - `catalog.getSystems` → `{ systems: [...] }`
  - `healthcheck.getConfigurations` → `{ configurations: [...] }`
  - `incident.listIncidents` → `{ incidents: [...] }`
  - `maintenance.listMaintenances` → `{ maintenances: [...] }`

  ### User Identity Enrichment

  `RealUser` and `ApplicationUser` types now include `teamIds: string[]` field with team memberships.

  ## Documentation

  See `docs/backend/teams.md` for complete API reference and integration guide.

### Patch Changes

- 97c5a6b: Fix Radix UI accessibility warning in dialog components by adding visually hidden DialogDescription components
- Updated dependencies [8e43507]
- Updated dependencies [97c5a6b]
- Updated dependencies [8e43507]
  - @checkstack/ui@0.1.0
  - @checkstack/auth-common@0.1.0
  - @checkstack/common@0.1.0
  - @checkstack/frontend-api@0.0.4

## 0.0.4

### Patch Changes

- f5b1f49: Improved BASE_URL handling with fallback defaults for local development.
- Updated dependencies [f5b1f49]
- Updated dependencies [f5b1f49]
  - @checkstack/common@0.0.3
  - @checkstack/ui@0.0.4
  - @checkstack/auth-common@0.0.3
  - @checkstack/frontend-api@0.0.3

## 0.0.3

### Patch Changes

- Updated dependencies [cb82e4d]
  - @checkstack/ui@0.0.3

## 0.0.2

### Patch Changes

- d20d274: Initial release of all @checkstack packages. Rebranded from Checkmate to Checkstack with new npm organization @checkstack and domain checkstack.dev.
- Updated dependencies [d20d274]
  - @checkstack/auth-common@0.0.2
  - @checkstack/common@0.0.2
  - @checkstack/frontend-api@0.0.2
  - @checkstack/ui@0.0.2

## 0.3.0

### Minor Changes

- 52231ef: # Auth Settings Page Refactoring

  ## Auth Frontend

  Refactored the `AuthSettingsPage` into modular, self-contained tab components:

  - **New Components**: Created `UsersTab`, `RolesTab`, `StrategiesTab`, and `ApplicationsTab` components
  - **Dynamic Tab Visibility**: Tabs are now conditionally shown based on user permissions
  - **Auto-Select Logic**: Automatically selects the first available tab if the current tab becomes inaccessible
  - **Self-Contained State**: Each tab component manages its own state, handlers, and dialogs, reducing prop drilling

  ## UI Package

  - **Responsive Tabs**: Tabs now use column layout on small screens and row layout on medium+ screens

- a65e002: Add command palette commands and deep-linking support

  **Backend Changes:**

  - `healthcheck-backend`: Add "Manage Health Checks" (⇧⌘H) and "Create Health Check" commands
  - `catalog-backend`: Add "Manage Systems" (⇧⌘S) and "Create System" commands
  - `integration-backend`: Add "Manage Integrations" (⇧⌘G), "Create Integration Subscription", and "View Integration Logs" commands
  - `auth-backend`: Add "Manage Users" (⇧⌘U), "Create User", "Manage Roles", and "Manage Applications" commands
  - `command-backend`: Auto-cleanup command registrations when plugins are deregistered

  **Frontend Changes:**

  - `HealthCheckConfigPage`: Handle `?action=create` URL parameter
  - `CatalogConfigPage`: Handle `?action=create` URL parameter
  - `IntegrationsPage`: Handle `?action=create` URL parameter
  - `AuthSettingsPage`: Handle `?tab=` and `?action=create` URL parameters

- 32ea706: ### User Menu Loading State Fix

  Fixed user menu items "popping in" one after another due to independent async permission checks.

  **Changes:**

  - Added `UserMenuItemsContext` interface with `permissions` and `hasCredentialAccount` to `@checkstack/frontend-api`
  - `LoginNavbarAction` now pre-fetches all permissions and credential account info before rendering the menu
  - All user menu item components now use the passed context for synchronous permission checks instead of async hooks
  - Uses `qualifyPermissionId` helper for fully-qualified permission IDs

  **Result:** All menu items appear simultaneously when the user menu opens.

### Patch Changes

- 54cc787: ### Fix Access Denied Flash on Page Load

  Fixed the "Access Denied" screen briefly flashing when loading permission-protected pages.

  **Root cause:** The `usePermissions` hook was setting `loading: false` when the session was still pending, causing a brief moment where permissions appeared to be denied.

  **Changes:**

  - `usePermissions` hook now waits for session to finish loading (`isPending`) before determining permission state
  - `PageLayout` component now treats `loading=undefined` with `allowed=false` as a loading state
  - `AuthSettingsPage` now explicitly waits for permission hooks to finish loading before checking access

  **Result:** Pages show a loading spinner until permissions are fully resolved, eliminating the flash.

- a65e002: Add compile-time type safety for Lucide icon names

  - Add `LucideIconName` type and `lucideIconSchema` Zod schema to `@checkstack/common`
  - Update backend interfaces (`AuthStrategy`, `NotificationStrategy`, `IntegrationProvider`, `CommandDefinition`) to use `LucideIconName`
  - Update RPC contracts to use `lucideIconSchema` for proper type inference across RPC boundaries
  - Simplify `SocialProviderButton` to use `DynamicIcon` directly (removes 30+ lines of pascalCase conversion)
  - Replace static `iconMap` in `SearchDialog` with `DynamicIcon` for dynamic icon rendering
  - Add fallback handling in `DynamicIcon` when icon name isn't found
  - Fix legacy kebab-case icon names to PascalCase: `mail`→`Mail`, `send`→`Send`, `github`→`Github`, `key-round`→`KeyRound`, `network`→`Network`, `AlertCircle`→`CircleAlert`

- ae33df2: Move command palette from dashboard to centered navbar position

  - Converted `command-frontend` into a plugin with `NavbarCenterSlot` extension
  - Added compact `NavbarSearch` component with responsive search trigger
  - Moved `SearchDialog` from dashboard-frontend to command-frontend
  - Keyboard shortcut (⌘K / Ctrl+K) now works on every page
  - Renamed navbar slots for clarity:
    - `NavbarSlot` → `NavbarRightSlot`
    - `NavbarMainSlot` → `NavbarLeftSlot`
    - Added new `NavbarCenterSlot` for centered content

- Updated dependencies [52231ef]
- Updated dependencies [b0124ef]
- Updated dependencies [54cc787]
- Updated dependencies [a65e002]
- Updated dependencies [ae33df2]
- Updated dependencies [32ea706]
  - @checkstack/ui@0.1.2
  - @checkstack/common@0.2.0
  - @checkstack/auth-common@0.2.1
  - @checkstack/frontend-api@0.1.0

## 0.2.1

### Patch Changes

- 1bf71bb: Hide "Change Password" menu item for non-credential users

  The change password feature now only appears in the user menu for users who have
  a credential-based account (email/password). Users who authenticated exclusively
  via OAuth providers (e.g., GitHub, Google) will no longer see this option since
  they don't have a password to change.

## 0.2.0

### Minor Changes

- e26c08e: Add password change functionality for credential-authenticated users

  - Add `changePassword` route to auth-common
  - Create `ChangePasswordPage.tsx` component with password validation, current password verification, and session revocation option
  - Add "Change Password" menu item in User Menu
  - Reuses patterns from existing password reset flow for consistency

### Patch Changes

- Updated dependencies [e26c08e]
  - @checkstack/auth-common@0.2.0

## 0.1.1

### Patch Changes

- 0f8cc7d: Add runtime configuration API for Docker deployments

  - Backend: Add `/api/config` endpoint serving `BASE_URL` at runtime
  - Backend: Update CORS to use `BASE_URL` and auto-allow Vite dev server
  - Backend: `INTERNAL_URL` now defaults to `localhost:3000` (no BASE_URL fallback)
  - Frontend API: Add `RuntimeConfigProvider` context for runtime config
  - Frontend: Use `RuntimeConfigProvider` from `frontend-api`
  - Auth Frontend: Add `useAuthClient()` hook using runtime config

- Updated dependencies [0f8cc7d]
  - @checkstack/frontend-api@0.0.3
  - @checkstack/ui@0.1.1

## 0.1.0

### Minor Changes

- 32f2535: Refactor application role assignment

  - Removed role selection from the application creation dialog
  - New applications now automatically receive the "Applications" role
  - Roles are now manageable inline in the Applications table (similar to user role management)
  - Added informational alert in create dialog explaining default role behavior

- b354ab3: # Strategy Instructions Support & Telegram Notification Plugin

  ## Strategy Instructions Interface

  Added `adminInstructions` and `userInstructions` optional fields to the `NotificationStrategy` interface. These allow strategies to export markdown-formatted setup guides that are displayed in the configuration UI:

  - **`adminInstructions`**: Shown when admins configure platform-wide strategy settings (e.g., how to create API keys)
  - **`userInstructions`**: Shown when users configure their personal settings (e.g., how to link their account)

  ### Updated Components

  - `StrategyConfigCard` now accepts an `instructions` prop and renders it before config sections
  - `StrategyCard` passes `adminInstructions` to `StrategyConfigCard`
  - `UserChannelCard` renders `userInstructions` when users need to connect

  ## New Telegram Notification Plugin

  Added `@checkstack/notification-telegram-backend` plugin for sending notifications via Telegram:

  - Uses [grammY](https://grammy.dev/) framework for Telegram Bot API integration
  - Sends messages with MarkdownV2 formatting and inline keyboard buttons for actions
  - Includes comprehensive admin instructions for bot setup via @BotFather
  - Includes user instructions for account linking

  ### Configuration

  Admins need to configure a Telegram Bot Token obtained from @BotFather.

  ### User Linking

  The strategy uses `contactResolution: { type: "custom" }` for Telegram Login Widget integration. Full frontend integration for the Login Widget is pending future work.

### Patch Changes

- Updated dependencies [eff5b4e]
- Updated dependencies [ffc28f6]
- Updated dependencies [32f2535]
- Updated dependencies [b354ab3]
  - @checkstack/ui@0.1.0
  - @checkstack/common@0.1.0
  - @checkstack/auth-common@0.1.0
  - @checkstack/frontend-api@0.0.2
