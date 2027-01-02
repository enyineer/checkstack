# @checkstack/backstage-common

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/catalog-common@3.0.1
  - @checkstack/embed-common@1.0.1
  - @checkstack/gitops-common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: @checkstack/backstage-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `BACKSTAGE_ANNOTATIONS`, `BACKSTAGE_ANNOTATION_IMPORT`, `BACKSTAGE_IDENTITY_LINK_METHODS`, `BACKSTAGE_IMPORT_SECRET_FIELDS`, `BACKSTAGE_OAUTH_AUTHORIZATION_PATH`, `BACKSTAGE_OAUTH_CLIENT_NAME`, `BACKSTAGE_OAUTH_CLIENT_TYPE`, `BACKSTAGE_OAUTH_DCR_REGISTRATION_PATH`, `BACKSTAGE_OAUTH_PKCE_METHOD`, `BACKSTAGE_OAUTH_REDIRECT_PATH`, `BACKSTAGE_OAUTH_REGISTRATION_METHOD`, `BACKSTAGE_OAUTH_SCOPES`, `BACKSTAGE_OAUTH_TOKEN_ENDPOINT_AUTH_METHOD`, `BACKSTAGE_OAUTH_TOKEN_PATH`, `BACKSTAGE_SOURCE_REF_PREFIX`, `BACKSTAGE_STATIC_CLIENT_CONFIG`, `BACKSTAGE_VOUCHED_LABEL`, `BackstageAnnotationName`, `BackstageIdentityLinkMethod`, `BackstageImportSecretField`, `backstageIdentityLinkMethodSchema`, `backstageLinkIgnoreListSchema`, `backstageSystemDisplayName`, `catalogEntitySourceRef`, `identityLinkLabel`, `isAllowedLinkLocation`, `isBackstageImportSecretField`, `isBackstageRefSegment`, `isImportAnnotationEnabled`, `isProvenIdentityLink`, `normalizeDirectoryKey`, `parseBackstageSourceRef`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

- fe5dedc: Settings links open what they name. A secret has the address `/settings/secrets/secret/<name>` and an integration provider `/settings/integrations/provider/<id>`, so a secret called "storage" and the Storage section no longer hide each other. "About this installation" has the tabs About, Updates and Usage reports, and Backstage is one page with the tabs Setup and Links. Every old address redirects, with its query and hash, so links in sent notifications and bookmarks keep working. Nothing has to be done after the upgrade.

  Pages with the same name got different ones: "Notification settings", "Automation settings", "Health check settings" and "Problem settings" are the settings pages.

  BREAKING CHANGES:

  - The route parameters of the secret and provider pages keep their names, but the paths changed. Build links with `resolveRoute`.
  - The Updates and Usage reporting settings pages are sections of `aboutSettingsPage`. The two Backstage settings pages are one, with the sections `setup` and `links`.
  - A settings page whose own route would hide one of its sections is refused by `bun run check:ia`, which names the route and the section.

- fe5dedc: The Backstage setup page works on one provider that you choose once, and says what it will do.

  - Team sync applies exactly the plan you previewed. When the catalog or the teams changed since, nothing is applied and you preview again.
  - Identity matching shows people by account name, and the matches belong to the method you chose.
  - The import preview lists only systems that really change, and counts the rest as up to date.
  - The provider form lets you choose teams by name, one line per Backstage group.
  - The links are a list like every other list, and all of it fits a phone.

  BREAKING CHANGES:

  - `backstage.previewTeamSync` returns a `previewId`, and `backstage.applyTeamSync` requires it. Pass the id of the preview the person saw.
  - `backstage.previewTeamSync` and `backstage.applyTeamSync` return `orphanTeams` with names instead of `orphanTeamIds`.
  - `backstage.confirmIdentityMapping` requires `backstageKey` and `checkstackProvider`. Pass the matching method the preview used.
  - `backstage.previewIdentityMapping` returns `ambiguous[].accounts` with names instead of `ambiguous[].userIds`.
  - `backstage.previewImport` counts unchanged systems in `unchangedCount` instead of listing them under `update`, and names systems instead of giving only their keys.

### Minor Changes

- fe5dedc: The limits a user sets for a connected app now hold on every route, and an access token can no longer change the account it belongs to.

  - A connected app (OAuth / MCP) may use what your teams give you only as far as the scopes you granted cover it, and its write level (read-only, create and change, everything) applies on the RPC and REST routes as it does over MCP. The administrator's limit is applied on every call.
  - A connected app that was granted read access only can no longer be treated as allowed to write because it carries no write level.
  - Your sessions and your tokens can no longer be listed with an access token or by a connected app. The Backstage team sync and the confirmation of Backstage identity matches need a signed-in person too; the previews stay open.
  - Procedures that change sign-in credentials, the contact address, sessions, tokens, notification channels or the members of a team answer `403` to a personal access token or a connected app. Do these signed in to Checkstack. A script that manages team members needs an application (API key) with the right role. Personal access tokens work as before for everything else.
  - A connected app opens the MCP server, not the chat of the app, and gets no private live updates.

  For plugin authors: declare `interactiveOnly: true` on a procedure only the person themselves may call (`defineSettings` takes `updateInteractiveOnly`, a hand-written AI tool takes `interactiveOnly`). `context.auth` applies the limits of the token by itself. Code that asks the auth service directly calls `credentialCoversRule`, and an HTTP handler that writes calls `credentialAllowsEffect`, both from `@checkstack/backend-api`.

- fe5dedc: A GitOps sync no longer removes objects because a file could not be read.

  When a repository or file cannot be read, a file list is cut off, a Checkstack file is not valid YAML, or Backstage answers with something unexpected, the sync applies everything else and removes nothing. The provider shows what is wrong as its sync error. A YAML file with an unknown alias or a circle of references no longer stops the whole sync.

  Names and texts with characters outside ASCII arrive unchanged from GitHub, and the private repositories of a GitHub user are found when the token belongs to that user.

  A very large GitHub repository whose file list GitHub cuts off is read folder by folder, entering only folders the path pattern can match. A file over 1 MB that has nothing to do with Checkstack no longer holds back a sync. A descriptor file over 1 MB, from GitHub or GitLab, is not applied; the sync error asks you to split it.

  For plugin authors: `Scraper.discoverFiles` returns `{ files, unread }`, where `unread` lists what could not be read.

- fe5dedc: The Backstage import is more reliable, and it gives imported systems an owner.

  - An imported system gets the Checkstack team of its Backstage owner, by the team settings of the provider: the team you chose for the group, the team made for the group, else the fallback team. It gets the team once; what you change afterwards stays.
  - A catalog answer that is not a list of entities, or that has an unreadable entity, fails the sync instead of looking like removed systems. Very long titles and descriptions are cut.
  - Names with capital letters now match between Backstage and Checkstack, for components, groups and people.
  - A link whose `checkstack.dev/system-id` annotation was removed or changed in Backstage goes away.
  - A rejected link no longer feeds the Checkstack widgets on the component's page.

- fe5dedc: Read Backstage group membership from the catalog's `hasMember` relations as well as `spec.members`.

  The team sync only read a Group's `spec.members`, which a catalog that declares membership on its users (`User.spec.memberOf`, the shape Backstage's own examples and most org providers use) never sets, so those groups synced to empty teams. A group's members are now the union of `spec.members` and its `hasMember` relations. Found by running the Backstage plugins against a live Backstage.

  Also export `backstageSetupRoutes` (the route map of Settings > Organization > Backstage setup), so the page is part of the route model like every other settings page.

- fe5dedc: Add the frozen Backstage preview interface (phase P1-freeze).

  - `@checkstack/embed-common`: a new platform package owning the versioned widget layout vocabulary (zod), the widget declaration and DTO envelope, and the `listWidgets` / `resolveWidgetData` / `resolveEntityLinks` read procedures. The widget layout JSON Schema and its sha256 are generated into `core/embed-common/generated/` (`bun run generate:embed-schema`).
  - `@checkstack/embed-backend`: a new platform package, a compiling skeleton that registers nothing yet; it exports the widget extension point.
  - `@checkstack/backstage-common`: a new domain package with the Backstage annotations, the entity-ref and source-ref formats and parsers, the OAuth DCR registration constants, the import provider config schema and the link provenance plus ignore-list types.

- fe5dedc: Backstage component-to-system linking on the Checkstack side (phase P1a).

  - `@checkstack/backstage-common`: the `backstageContract` (report a link, list the review, reject/restore a claim, accept a suggestion, read one claim), the review schemas, and the Backstage links settings page under Organization.
  - `@checkstack/backstage-backend`: the persisted component-to-system link store with the audited ignore list (new migration), the review/reject procedures, and the entity-link provider the embed platform resolves `embed.resolveEntityLinks` through (annotation links scoped per viewer, name suggestions never applied automatically).

- fe5dedc: Backstage import, team sync, identity linking and the link review fixes (phase P2).

  - `@checkstack/backstage-common`: the `backstage` import provider config form and pure import logic (allow-list selection, the folded entity name from `backstage:<namespace>/<kind>/<name>`, the synthesized System manifest, the dry-run plan); the team-sync dry run (never removes a manual member); the identity decision logic (only the OAuth connect is proven, same-IdP and directory matches are vouched, an ambiguous directory key never links) with the identity audit-log entry schema; the readable link source (`describeLinkSource`) and the pinned "Reject link" glossary.
  - `@checkstack/backstage-backend`: the `backstage` GitOps provider type and catalog scraper, registered through `gitopsProviderTypeExtensionPoint` (provenance, ownership, the sync lock and orphan handling are the shared machinery), and the import AI guidance.
  - `@checkstack/backstage-frontend`: the review's "Why" column renders a readable, linked source, and the claim action says "Reject link".

- fe5dedc: Backstage team sync, identity mapping and the admin setup page (phase P2b).

  - `@checkstack/backstage-common`: the team-sync additions (`buildTeamGroups`, `normalizeMemberRef`, the existing team id and a summary on a plan entry), the identity-mapping dry-run schemas, and the procedures `listImportProviders`, `previewImport`, `previewTeamSync`, `applyTeamSync`, `previewIdentityMapping` and `confirmIdentityMapping`, plus the `backstageSetupSettingsPage` (Settings > Organization > Backstage setup).
  - `@checkstack/backstage-backend`: the team sync is persisted (which teams the import manages and which members it added, two new tables) and applied by the import sync worker through the `gitops.sync.providerCompleted` hook; the identity mapping confirms a match as a `vouched` identity in the existing personal-identity store and writes to the existing identity audit log. The admin setup page wires all three dry runs.
  - `@checkstack/backstage-frontend`: the Backstage setup page (import preview, team sync, identity matching), each a dry run with a confirm before it is applied.

- fe5dedc: Backstage setup review fixes (phase P2c).

  - `@checkstack/backstage-common`: imported systems get a DISPLAY name from the entity (`metadata.title`, else `metadata.name`); the dry-run plan carries it as `systemName` and the stable folded provenance key separately as `systemKey`. The import provider config gains `displayName` and `groupTeamMap`, with `backstageProviderName` deriving the picker name (configured name, else the catalog host). The team-sync plan names how each target team was chosen (`mappingSource`), and the apply result lists the `unresolvedMembers`. `listImportProviders` returns a `name`; `previewIdentityMapping` and `confirmIdentityMapping` take a `method` (`directory` or `same-idp`), and the known key lists (`BACKSTAGE_DIRECTORY_KEY_OPTIONS`, `BACKSTAGE_SAME_IDP_SUBJECT_KEYS`) back the pickers.
  - `@checkstack/backstage-backend`: the provider picker gets a readable name, the team sync carries the admin group-to-team map into the plan and records an identity audit entry (`team-sync-applied`) with the acting admin on every apply, and the identity mapping runs and confirms both the directory-key and the same-IdP methods (the latter labelled "matched by the same sign-in provider").
  - `@checkstack/backstage-frontend`: the setup page follows the v6 mockup. The provider picker shows the name with the URL as secondary text. The import plan shows the display name with the stable key below it. The team sync explains the unresolved members inline. The identity section has the Connect button / Same SSO / Directory key method cards, labelled key pickers, tone-by-value count chips (zero is neutral) and one inline status line per section instead of stacking toasts. It now depends on `@checkstack/auth-common` for the sign-in provider list.

- fe5dedc: Backstage link P6 fixes: the annotation-link reporter, the identity-mapping
  service scope, the home-widget identity resolution and the link-source
  allow-list.

  - `auth.listUserIdentityFacts` now admits the `backstage` service, and a scope
    refusal is no longer swallowed as "no accounts" (a refusal surfaces loudly).
  - The Backstage backend reports every entity carrying `checkstack.dev/system-id`
    as an annotation link, on a schedule and after every catalog sync; systems an
    import created get an `imported` provenance link. The provenance read pages
    with the pagination contract's maximum (100) instead of asking for 500 in one
    request, which the contract rejected at runtime so the post-sync hook stored no
    imported link. A `home` widget resolves the
    viewer's "my systems" from their Checkstack identity (the systems their teams
    own or edit, plus the systems they follow, intersected with what they can
    read) instead of a non-existent link on their user entity ref.
  - The automatic post-sync team sync writes a `team-sync-applied` identity audit
    entry with the `service:backstage` actor, exactly like the manual apply.
  - `confirmIdentityMapping` re-runs the plan and drops a match the matcher would
    call ambiguous, so "ambiguous never links" holds at write time.
  - A link location and its rendered source URL are scheme-checked
    (`http`/`https`/`mailto`) at write and at render.
  - `backstageIdentityAuditEntrySchema` (dead, with an action enum that did not
    match the real audit actions) is removed.

- fe5dedc: Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

  `ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

  `bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

  BREAKING CHANGES:

  - `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
  - `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
  - ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
  - ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
  - ai-common: new `getToolTitles` RPC (`ai.chat.use`).

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: The assistant asks before it tests something or takes something away.

  - Tools that contact an address you did not configure, or that run code the assistant wrote, are no longer "reads" that run without a question: trying a health check draft, testing a connection, a sign-in method, a phone provider or a telemetry source, probing a URL and testing a script now show a card in approve mode. The assistant reads the outcome after you approve and continues with your question.
  - A health check test that uses a stored secret, runs a script or tries a change to a saved check always needs your yes, also in auto mode.
  - Changes that delete data, take access away or install code always need your yes, for example replacing a user's roles, shortening how long data is kept, installing a plugin or a script package, and replacing a secret's value. They are not available to unattended AI actions or to MCP connections limited to "Create and change".
  - Plugin authors can mark single inputs of a tool this way with `destructiveWhen` on the `ai` metadata, built with `whenInput` from `@checkstack/common`; `aiCallEffect` gives the effect of one call. `defineSettings` accepts an `effect` for its update tool.
  - An AI action in an automation no longer has the "Probe a URL" tool.

- fe5dedc: Changing the server address of a GitOps provider asks for its access token again.

  A stored token is not sent to a new address. People who may use stored secrets can still change the address without entering it.

- fe5dedc: Backstage team sync: a catalog sync no longer creates or changes teams; teams are created only by the explicit Apply sync. Applying is idempotent and serialized per provider across pods (advisory lock), a group is bound to one team (unique provider + group ref, with a migration that keeps the oldest binding of any existing duplicates), and an existing team with the same name is adopted instead of duplicated. Existing duplicate teams stay (their data is untouched) and can be deleted in Teams.
- fe5dedc: The assistant's confirm cards name records instead of showing their ids. This covers every write tool: a missing record, or one you may not read, reads "Unknown <thing>". Incidents are named by reference and title, also in pickers and team grants.

  A plugin can declare `ai.names` on a write procedure for id fields the platform cannot name by itself.

- fe5dedc: The package has a README and a description on npm, and says whether plugin authors compile against it. CI reports a changed signature of every such package.
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/common@1.0.0
  - @checkstack/catalog-common@3.0.0
  - @checkstack/auth-common@1.0.0
  - @checkstack/gitops-common@1.0.0
  - @checkstack/embed-common@1.0.0
