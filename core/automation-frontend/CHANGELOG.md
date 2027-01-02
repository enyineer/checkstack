# @checkstack/automation-frontend

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1
  - @checkstack/ui@2.0.1
  - @checkstack/ai-common@1.0.1
  - @checkstack/ai-frontend@1.0.1
  - @checkstack/auth-common@1.0.1
  - @checkstack/auth-frontend@1.0.1
  - @checkstack/automation-common@1.0.1
  - @checkstack/frontend-api@1.0.1
  - @checkstack/gitops-frontend@1.0.1
  - @checkstack/integration-common@1.0.1
  - @checkstack/problems-common@1.0.1
  - @checkstack/script-packages-frontend@1.0.1
  - @checkstack/secrets-frontend@1.0.1
  - @checkstack/template-engine@1.0.1
  - @checkstack/tips-common@1.0.1

## 1.0.0

### Major Changes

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

- fe5dedc: One duration formatter for the whole platform: `formatDuration({ ms, style, smallest, maxParts, fractional })` in `@checkstack/common`. The per-plugin copies delegate to it.

  BREAKING CHANGES:

  - `@checkstack/ui`: `formatDuration` is removed. Import `formatDuration` from `@checkstack/common`.
  - `@checkstack/automation-frontend`: `formatDuration` is removed. Use `runElapsed({ startedAt, finishedAt })` for a run's elapsed time, or `formatDuration` from `@checkstack/common`.

- fe5dedc: Slot metadata gates with one serializable `Gate`, the `?system=` filter has one helper set in `@checkstack/common`, and no frontend hard-codes an app path (every link goes through `resolveRoute`).

  BREAKING CHANGES:

  - `@checkstack/frontend-api`: slot metadata that used `accessRule` (`HomeSectionSlot`, `ShellRightPanelSlot` and the other gated slots) now takes `gate?: Gate`. `createSlot` rejects a metadata type carrying a bare `AccessRule`. Pass `gate: { anyRule: [rule] }` or `{ procedure }`.
  - `@checkstack/catalog-common`: system tab and `SystemSettingsSectionsSlot` metadata `readAccess` is renamed `readGate` and takes a `Gate`. `systemTabReadAccess` is removed; use the tab's `readGate`.
  - `@checkstack/telemetry-common`: `SignalsExplorerTabMetadata.access` is replaced by `gate: Gate` (the `{ procedure }` of the tab's multi-stream read).
  - `@checkstack/dashboards-common`: `EXPLORE_QUERY_PATH` is removed. Use `resolveRoute` with the dashboards explore route.
  - `@checkstack/automation-frontend`: `automationsForSystemHref` is removed. Use `systemFilterHref` from `@checkstack/common` with the automations route.

  `@checkstack/common` adds `SYSTEM_FILTER_PARAM`, `readSystemFilter`, `readSystemFilterName`, `writeSystemFilter`, `withoutSystemFilter` and `systemFilterHref`.

- fe5dedc: Remove every platform -> domain package dependency and add `bun run check:dependency-direction` (wired into PR checks) so it cannot regress.

  - satellite-backend no longer imports healthcheck-backend / healthcheck-common: it owns `satelliteCheckBridgeExtensionPoint` (assignments, result ingest, config secrets) which healthcheck-backend fills. satellite-common now owns its result wire schema (`SatelliteRunResultSchema`); a parity test in healthcheck-backend keeps it identical to the canonical run result.
  - automation-backend no longer imports healthcheck-common: it owns `automationHealthStateExtensionPoint`, filled by healthcheck-backend.
  - ai-backend no longer imports catalog-common: `aiSystemScopeExtensionPoint` (filled by catalog-backend) supplies the system access rules, and the `SystemSignal` shapes now live in triage-common (catalog-common re-exports them).
  - notification-frontend and automation-frontend no longer import catalog-common: catalog-frontend fills its own browse boundary and system tab slots; `BulkSubscriptionStatusProvider` takes a generic `resources` prop.

  BREAKING CHANGES:

  - The unused service procedures `getAssignmentsForSatellite` and `ingestSatelliteResult` are removed from the healthcheck contract (the satellite bridge replaces them).
  - `HealthCheckStatusSchema`, `RunTimingsSchema` and `HealthCheckRunResultSchema` are now the satellite-common schemas (same shape).
  - `BulkSubscriptionStatusProvider` props changed from `systemIds` / `groupIds` to `resources`.
  - The automation dispatch dependency `healthCheckClient` is now `healthStateProvider`.
  - `@checkstack/automation-frontend` no longer contributes the system hub Automations tab (catalog-frontend does).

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

- fe5dedc: Automations say what they do and what went wrong, in plain words:

  - A run that went on after a failed step ends as "Finished with errors", never as succeeded, and names the step and the reason. The runs lists show the reason of every failed run.
  - The Automations tab of a system also lists runs started by an incident, a problem or another event about that system. Existing runs are matched on upgrade.
  - A delay or a wait that is over is no longer shown as waiting in a run that finished.
  - "What happened" on a run's page uses names and your local time instead of ids and time codes.
  - In the editor each card says in a sentence what it does. A problem shows on the one card that has it, and right away for a saved automation.
  - Saving is one bar at the bottom of the editor that links to each problem. The on/off switch, "Run now" and the tabs Edit, Runs and Results are at the top. Who it runs as is no longer hidden under "Advanced".
  - "Run now" asks which system it is about and for the other values of the event. The event as JSON is under "Advanced".
  - "Artifacts" are called "Results" on every page. The names in YAML and in the API stay the same.

  BREAKING CHANGES:

  - `AutomationRun` and the runs of `listRunsForSystem` have the required field `failedSteps` and the optional field `problem`.
  - `listRuns` with `status: "success"` leaves out runs with a failed step; ask for `finished_with_errors` to get those.
  - The payload of `automationHooks.runChanged` has `systemIds`, the systems the run is about.
  - `@checkstack/automation-frontend`: `runStatusToKind` is removed. `RunStatusPill` takes `run` instead of `status`.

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

- fe5dedc: The list of all automation runs shows the runs of the automations you may see, so members of a team can use the **Runs** tab too, and runs of private automations stay private. Who may start an automation can now also cancel its runs. **Test this step** is only shown to people who may change the automation.
- fe5dedc: The automation editor offers the new **Find artifact** and **Close artifact** steps (under **Data** in **Add step**), with their own cards, collapsed summaries and field help. A find step's match is offered in template autocomplete as `artifacts.<id>.<name>` for the steps after it.
- fe5dedc: Show automation artifacts in the UI.

  - An automation now has an **Artifacts** tab (`/automations/:automationId/artifacts`): the records its steps produced with their type, key (a system key shows the system's name and links to it), Open/Closed state with the closed time, created time and the producing run. Filter by state (open by default) and type, load older ones with "Load more", and expand a row to read the artifact's data. It needs the same access as the automation.
  - A system's Automations tab gains an **Automation records** section listing the open artifacts about that system, grouped by automation. It is hidden when there are none or you cannot read automations.
  - `@checkstack/automation-common` adds `AutomationEntityLinkSlot`, through which the plugin owning an entity kind resolves ids (such as artifact keys) to named links, and the `artifacts` route. Catalog contributes the `catalog.system` resolver.
  - `@checkstack/automation-frontend` exports `ArtifactDataView`, `artifactTypeLabel` and `artifactFiltersToParams` for other plugins' artifact surfaces.
  - `@checkstack/common` adds `APP_DOC_SLUGS.automations`.

- fe5dedc: Debug an automation from a past run.

  - The automation editor has one **Example data** choice (latest run, a recent run, or the schema example) shared by every test tool: the trigger filter's sample event, **Test this step**, the script test panel (its "Load from run" dropdown is now this shared picker) and the example values in the fx picker and `{{` completion. A sentence next to the picker says where the values come from, and a run that is no longer stored is named plainly and replaced by the schema example.
  - A run's page has a **Debug in editor** button, shown to users who may edit the automation, that opens the editor with the run preselected (`?exampleRun=<runId>`). The editor keeps `?exampleRun` in sync with the picker (replacing the history entry; `schema` for the schema example, removed for the latest run).
  - `getExampleScope` accepts an optional `runId` (only runs of the same automation; values are redacted exactly like the latest-run example) and returns `runId`, `runStatus`, `missingRunId` and the new `source: "run"`.
  - `getRunScopeForReplay` now redacts sensitive-looking keys (token, password, api key, ...) in the trigger payload, artifacts, variables and loop item with the same function as `getExampleScope`, so every test tool shows identical values for a run. A replayed script that needs such a value gets `[redacted]`; type a test value into the sample context instead.

- fe5dedc: Rework the automation editor layout in the style of Home Assistant.

  - Clicking a trigger, condition or step opens its settings in a panel docked to the right of the automation (a bottom sheet on small screens) instead of an overlay. The automation stays visible and scrollable and the open row is highlighted. Drag the panel edge or use the arrow keys on it to resize; the width is remembered in this browser. Steps inside blocks open in the same panel with a breadcrumb and a Back button. Escape or the close button closes it and returns focus to the row. The panel follows its item, not its position: deleting or reordering other rows, or undo, never switches it to a different item, and it closes when undo removes the item.
  - One Add dialog replaces the three pickers. It opens on the right tab for where you clicked (Triggers, Conditions, Actions, Building blocks), shows a preview of the highlighted item with an Add button, and works from the keyboard (type to search, arrows to move, Enter to add). Flow kinds such as choose, repeat and delay are listed under Building blocks, and a condition can be added inside actions as a condition step. A new item opens in the panel right away.
  - Undo and redo for the whole draft: toolbar buttons and Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y, up to 75 steps, with a burst of typing in one field counted as one step. Switching between Visual and YAML is a step. Inside a text field or the YAML editor the field's own undo applies. Saving or loading starts a fresh history.
  - The metadata card now sits above the automation so the panel can dock beside both.

- fe5dedc: Understand and test automations without leaving the editor.

  - Run page: a plain-language "What happened" panel (`explainRun`): trigger, filter with actual values, stopping condition, failed steps with a reason and a suggested fix, plus "Explain with the assistant" and "Check this event".
  - "Check an event" (`checkEvent`) shows why an event would or would not start an automation, using the last real event or a schema example.
  - Variable picker and `{{` completion show example values from the last run (redacted) or from the trigger schema, with a label saying which (`getExampleScope`).
  - "Test this step" (`testStep`): preview rendered inputs, dry run (actions declare `dryRun`, surfaced as `supportsDryRun`), or run for real after explicit confirmation. Runs as the automation's service account with operate access.
  - `useOpenAssistant()` in `@checkstack/ai-frontend` opens the assistant panel with a prefilled prompt and context; used by the empty state and "Ask the assistant to change this".
  - AI parity: the four new procedures declare `meta.ai`, with an "Explaining and testing automations" guidance section.

- fe5dedc: Make building automations easier for first-time users. Fix the trigger filter row so the field path is never clipped (container-query grid that stacks when narrow) and the "without {{ }}" hint wraps cleanly; add "i" help to triggers, filters, conditions, actions, wait/delay, run as, concurrency and Run now; show example values in the filter field picker; add "Test with a sample event" under trigger filters; add a concconcurrency scope setting; and replace the empty automations list with a guided start (template, assistant, blank).
- fe5dedc: Add outcomes to the automation editor.

  - The Add dialog opens on a new **Outcomes** tab where triggers and conditions are added: outcome triggers grouped by domain and worded as what happens ("System becomes unhealthy"), or their condition labels ("System is in maintenance") where conditions are added. An optional target picked first narrows the list to outcomes that can target it and is carried into the new item. The generic trigger list moved to **Advanced: events**.
  - New target picker: chips grouped by dimension (only the dimensions the outcome supports), search through `automation.searchTargetOptions`, an **Exclude...** section, environments shown as **Limit to environments**, a live "Matches 14 systems · 2 hidden" preview through `automation.previewTarget` with problems shown inline, and full keyboard support. Read-only without manage access.
  - Outcome triggers read as a sentence ("When [target] -> System becomes unhealthy · Trigger when: Each / First / All") with the outcome's settings and id / filter / dwell / rate under **More options**; their rows summarize in the same sentence form.
  - Outcome conditions come from `automation.listOutcomes`, so condition-only outcomes ("System has an open incident") can be added too. They get a target, settings, **Passes if: Any / All** and an optional minimum held time, shown only when the outcome knows since when it holds (a stored value stays visible with a note).
  - **First / All** are offered only for outcomes that support them.
  - **Check an event** lists an outcome trigger's target, edge and behaviour steps and a per-member table when the backend returns them, and offers **Check as a member**: pick a targeted system and check the event the outcome would see for it (the backend's `member` input).
  - Outcome rows name their targets ("group Payments", "3 systems: A, B, +1") from one shared, cached id lookup per dimension for the whole editor (`searchTargetOptions` with `ids`, in chunks of 200).

- fe5dedc: Automations in mode `queued` ("Wait, then run") now wait. Before, a new event started a run at once, side by side with the running one, up to `max_runs`, and every event above that was dropped without a trace.

  - One run at a time per automation, or per system or incident with `concurrency_scope: context_key`. New events wait and start in the order they arrived, also across restarts and with several instances.
  - `max_runs` applies to `parallel` only. Stored `queued` automations need no change: they run one at a time from the upgrade on. Use `parallel` if you want runs side by side.
  - A waiting run is listed as "Waiting for the run before it" (run status `pending`, with `queuedAt`) and can be canceled. Turning the automation off cancels what waits.
  - At most 100 runs wait per group and 1000 per automation. Events beyond that are counted, and one skipped run with the reason records each filled queue.
  - An automation page now says how many events were skipped while a run was active (mode `single`, the `parallel` limit or a full queue) and when the last one arrived. The same is `skippedEvents` in the API and for the assistant. The count starts over when the run settings change.
  - The notice after the upgrade names this change on instances that have a `queued` automation with a limit above 1.

- fe5dedc: Add Settings > Organization > Automations, where an admin sets how long finished automation runs and their artifacts are kept.

  "Test this step" shows the issues when a real test run returns an artifact its type rejects, with the same error a real run gives.

- fe5dedc: The target picker of an outcome condition offers **This run's system** as its first choice (never on triggers), and the condition reads as a sentence such as "This run's system is in maintenance" or "All of this run's systems are in maintenance". It is disabled, with the reason, when no trigger of the automation is about a system and no "Set this run's system" step runs before the condition (the same rule as the save warning). The condition card gets **If the run has no system: Fail / Pass / Stop the run**, and the preview shows what it resolved to in the selected example run. A new **Set this run's system** building block makes the run about the systems of an earlier step's output or a list of ids.
- fe5dedc: The automation template gallery shows what each template needs on this instance ("Needs: Jira connection"), lists ready-to-use templates first, and keeps a template with an unmet requirement openable with a note and a link to where to set it up. A `?template=` link naming a moved template's former id still opens it.
- fe5dedc: A stored automation that can never run as written now tells you so, without opening the editor.

  - An automation that refers to something that no longer exists (a field its trigger does not have, such as `p95LatencyMs` on a health-check number trigger, or a removed trigger or action) never fired and nothing said so. The automations list now shows "Needs attention" with the first reason, the automation's own page shows every reason, and the same text is a problem of the new kind "Automation needs attention" on the Problems page.
  - The check uses the same validator the editor and every save use. It runs when the server starts (one server, safe to repeat) and after every save; reading the list never validates. The answer lives in the shared problem store, so every server gives the same one.
  - Nothing is rewritten. `p95LatencyMs` has no successor to move to: `latencyMs` is the latency of one run and p95 is a statistic over a window, so a silent rewrite would change what the automation means. Fix it in the editor, for example with a condition on `health.system.p95_latency_ms`.

  `Automation` gains an optional `needsAttention: { reasons: string[] }`; older servers leave it out and older browsers ignore it.

- fe5dedc: Explain structured automation conditions part by part. "Check an event" and a run's "What happened" panel now break all / any / not, numeric, time and system state conditions into clauses with the actual and expected value of each part, instead of a bare pass or fail. A time part names the clock and timezone it used; a state part shows the system's status and how long it held it. Explanation clauses gain optional `expected`, `detail` and `depth` fields (additive), and the run page and event check indent nested parts under their group. The explainer shares its leaf checks with the dispatch evaluator, so the two cannot disagree. A condition step that stops a run now records the values it read (redacted) and the time it checked on its step result, so a finished run is explained as the step saw it. Older steps fall back to the run's saved scope while it is kept (so `variables.*` are what the run saw), otherwise from a live health read through the same enrichment dispatch uses, and each part says which source it used.
- fe5dedc: Unit-aware durations and labelled pickers in the automation editor.

  - Delay, wait timeouts, dwells and rate windows use the shared `DurationInput` with quick picks and the schema's bounds, shown inline. Values are stored in the same shape as before (`delay.seconds`, `timeout_seconds`, `window.minutes`, the `for:` object); a templated dwell stays editable instead of being cleared.
  - Every fixed-choice picker shows a sentence-case label instead of the stored value (repeat mode, condition kind, numeric operator, health status, rate re-fire, concurrency mode and scope).
  - **Max concurrent runs** only appears for the parallel and queued modes.
  - `@checkstack/automation-common` exports `AUTOMATION_DURATION_FIELDS`, the editor's storage unit, bounds and presets per duration field, checked against the definition schema by a test.

- fe5dedc: Adopt the `instanceAccess` union and the `listFilter` read scope.

  Every list and search that used the `listKey` post-filter (34 endpoints) now applies the caller's read scope inside its query, so pages and totals count only readable rows. Health-check and dependency bulk reads keyed by system id (`getBulkRunStats`, `getBulkSystemHealthStatus`, `getBulkSystemHeartbeat`, `getBulkSystemHealthMatrix`, `getBulkWarnings`) now authorize on `catalog.system` read instead of a type nobody holds grants on, so team-scoped callers see their systems. Redundant `registerAccessRules` calls are gone (the router registers the rules its contract uses). The scaffold templates use the new API. Rule ids and persisted grants are unchanged.

- fe5dedc: Platform frontends no longer depend on `@checkstack/catalog-common`. Following the dependency-direction rule, the catalog now plugs into the platform instead of the platform reaching into the catalog. Behaviour is unchanged for a normal install.

  - `status-page-common` adds `StatusPageScopeSourceSlot` (plus the `StatusPageScopeOptions` types). The status-page builder reads its system, group and environment pickers from it, and `catalog-frontend` contributes the loader.
  - `automation-common` adds `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER`. The automation editor's `state` condition picker reads its entities from the resolver contributed under that name through `AutomationOptionsResolverSlot`, and `catalog-frontend` contributes it.
  - `ai-frontend` exports `loadSystemMemoryButton` (and `SystemMemoryButtonProps`). The "Assistant Memories" button now takes `systemId` / `systemName` instead of a catalog `System`, and `catalog-frontend` mounts it in its own `SystemMetaSlot`.
  - `catalog-frontend` now fills its own `CatalogSystemActionsSlot`, `CatalogSystemBulkActionsSlot` and `SystemMetaSlot` with auth's `ScopeToTeamAction`, `BulkScopeToTeamAction` and `ResourceManagedBy`.

  BREAKING CHANGES:

  - `@checkstack/auth-frontend` and `@checkstack/ai-frontend` no longer contribute to the catalog's system slots: the slot extension ids changed from `auth.catalog.*` / `ai.system-meta.memories` to `catalog.*`. Look the extensions up by the new ids; installs that load `catalog-frontend` need no change.
  - `@checkstack/ai-frontend`: the "Assistant Memories" button takes `systemId` / `systemName` instead of a catalog `System`. Pass the two fields.

  The status-page builder and the automation `state` condition picker show no catalog data unless a plugin contributes it through the new slot / resolver name (`catalog-frontend` does).

- fe5dedc: Migrate to the single `Gate`, synthesized settings routes and typed route placement (route ids, paths and legacy redirects are unchanged; some settings pages gain a `:section` deep-link route).
- fe5dedc: Automations page tabs and the page-aware Assistant panel.

  **Automations.** The Automations page now has four tabs, each at its own URL: Automations (`/automations`), Runs (`/automations/runs`, new: every automation's runs with an automation column and a status filter), Templates (`/automations/templates`, the template gallery) and Playground (`/automations/playground`). The palette gains an "Automation runs" command.

  **Assistant.** The Assistant right-hand panel (top bar, `Ctrl+J` / `Cmd+J`) is now a full conversation instead of a placeholder. Each user turn sends a `pageContext` (path, route id, breadcrumb trail, route params, declared subjects) so "is anything wrong here?" needs no ids; a chip names the page and lets the user stop sending it. "Open full view" continues the conversation at `/assistant?conversation=<id>`. The chat UI moved into a shared `AssistantConversation` component used by both views, restyled to Porcelain (no gradients or shadows). The backend adds the page to the system prompt as an untrusted-data block after the stable prefix; it grants nothing, since every tool call is still authorized as the user.

  - ai-common: new `ChatPageContextSchema`, `clampPageContext` and `PAGE_CONTEXT_LIMITS`.
  - ai-backend: `/api/ai/chat` accepts an optional `pageContext` on a user turn; new `buildPageContextPreamble`.

  Upgrade notes (not a breaking change to any package API):

  - `automationRoutes.routes.create` moved from `/automations/new` to `/automations/templates` (the old URL redirects). `automationRoutes.routes.playground` is now a child page of the Automations page instead of a sidebar entry, and a new `automationRoutes.routes.allRuns` route exists.
  - The `/assistant` full view is no longer a sidebar entry (`ia.listed: false`); reach it from the panel or the palette. Its page title is now "Assistant".
  - automation-frontend no longer exports page modules `AutomationListPage`, `AutomationTemplatePickerPage` or `TemplatePlaygroundPage` (they were internal lazy-loaded pages).

  State and scale: no new state. The page context is per turn and never stored; the panel's open conversation id lives in the browser tab's sessionStorage; conversations stay in shared Postgres as before.

- fe5dedc: Sentence-case the backend-registered display names that users see: automation trigger, action and event names ("Create incident", "System created"), health-check strategy, collector and chart metric names ("Avg response time"), access-rule descriptions, notification group titles and email action labels. The fallback label for an unannotated collector field is sentence case too. The public status page hero and status rows show the status as glyph plus word instead of a coloured stripe or tinted fill. A new unit test (`scripts/check-display-name-case.test.ts`) fails when a backend registers a Title Case display name.

  Upgrade notes (not a breaking change to any package API):

  - display text only; ids, keys and stored values are unchanged. Anything that matches on the old display text (for example automation action names such as "Create Incident", collector names or chart labels) must use the sentence-case text.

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

- fe5dedc: Automations open and close problems.

  - New actions `automation.open_problem` (title, severity defaulting to error, optional system, environment, key and facts) and `automation.close_problem` (the same key fields and `recoveryMinutes`). One problem per automation and key; the key is derived from the system and environment when empty. Both produce the typed `automation.problem` artifact (`problemId`, `href`, `state`, `key`). Dry runs validate the whole step and report every issue at once.
  - New kind `automation.problem` for these, readable through the automation.
  - New kind `automation.run-failing`: a failed run opens it, the next successful run closes it; automation managers are told without a follow. Problems are deleted with their automation.
  - AI guidance section "Opening and closing problems", evidence renderers, and the SLO template "Open a problem while an SLO's error budget is low".
  - `RunChange` (the run store's change listener) now carries `automationId`, `errorMessage` and `triggerEventId`.

- fe5dedc: Problem stories for the platform kinds. Every report and close of "Queue lag", "Satellite offline", "Script package vulnerability", "GitOps sync failing", "Automation failing", "Automation problem" and "Webhook deliveries failing" now carries a plain-language story: a headline that names the real subject (for example "Automation 'Page on-call for checkout' failed 3 times in a row at step 'Send Slack message'"), findings named after the failing thing with human field names and units, stable ids, and links (subject, "Open run" / "Open GitOps provider" / "Open satellite" / "Open queue settings", related). Each owning frontend plugin registers a story link resolver for its namespace (`queue`, `satellite`, `script-packages`, `gitops`, `automation`) that hides links the caller may not read.

  - Automation: a failed run's story names the failed step by its action display name and counts the failed runs in a row.
  - GitOps: the problem title, summary and notification now use the provider type's display name ("GitHub acme/infra") instead of the raw provider type id; the evidence records it as `typeLabel`.
  - The evidence renderers of old problems no longer show plugin ids (the GitOps provider type, the automation trigger event id).

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: An automation that names something that does not exist is reported when you save it.

  - Saving refuses a template that can never resolve (an unknown trigger, step, artifact or variable) and warns about a field the trigger does not list. Before, the text was silently empty when the automation ran.
  - The health-check number trigger refuses a field that is not part of a check result, such as `p95LatencyMs`, which never fired. Use `latencyMs` or a collector value, or a condition on `health.system.p95_latency_ms`.
  - Automations you already have keep running, and can be edited even when they contain such a reference.
  - Health-check triggers now carry the system name, the check name and the environment, so `{{ trigger.payload.systemName }}` works.

  For plugin authors: a trigger can declare `validateConfig`, a numeric trigger `describeInvalidField`, and an entity trigger's `toPayload` may be async.

  BREAKING CHANGES:

  - `automation.createAutomation` and `automation.updateAutomation` answer the automation with an optional `warnings` list.
  - Declare every field your payload can carry in `payloadSchema`: a reference to an undeclared field is shown to the author as a warning.

- fe5dedc: Empty states: empty run lists are no longer nested in a second border.
- fe5dedc: Final pre-1.0 UI QA sweep. Dialog footers use the shared `DialogCancel`; the health check and satellite lists keep one visible action and move the rest into a row menu; percentage charts are capped at 100; detail pages that cannot find their record name what is missing; the system health status-page widget now publishes its public system labels (`defineWidgetType` accepts and forwards `publicSystemLabels`).

  Shared components: one clock convention everywhere (a 12-hour clock has no leading zero and a screen never mixes 12h and 24h; new `formatClockTime` and `formatWeekdayDateTime`), a date-only mode for `DateTimePicker`, `AccessDenied` with a clearer title and a way back to Home, a single-item breadcrumb trail is hidden, the save bar of a settings page built on the create kit reads "No changes" until something changes, the connector enable switch sits on the right, key-value rows stack on phones, sheet close buttons show a focus ring only on keyboard focus, and the Explore and Monitors hubs describe each card. `SettingsForm` no longer claims a never-saved secret is stored (new optional `storedSecretFields`).

  `SettingsForm` shows a secret as stored only when it is listed in the new `storedSecretFields` prop; callers that relied on every secret reading as stored must pass the stored keys.

- fe5dedc: Plugin-defined ids are shown by their display names everywhere. New display-name namespaces: `plugin` (pluginmanager-frontend, backed by the new `pluginmanager.getPluginTitles` procedure), `automationTrigger`, `automationAction` and `artifactType` (automation-frontend), `notificationStrategy` (notification-frontend), `resourceType`, `accessRule` and `authProvider` (auth-frontend).

  Raw ids no longer appear in automation run details, the trigger and template owner badges, the role editor, linked-account requests, team resource grants and coverage, resource pickers, delivery attempts, log pattern chips, storage backend labels, dashboard "not installed" messages, satellite readiness and the cache runtime panel. Home sections require a title. The `checkstack/no-raw-id-display` lint rule now flags `IdText` used as a definition label and names guessed from ids, `renderProblemEvidence` fails when a renderer prints a plugin-defined id, and the E2E id-leak scanner flags `<pluginId>.<slug>` text.

- fe5dedc: Step tests and the template playground show their outcome in `ResultViewer`. Run payloads, artifacts and step results render as `ResultValue` trees instead of raw JSON blocks and a read-only editor.
- fe5dedc: System hub follow-ups.

  - Automations tab on the system page: the automations that acted on the system and their latest runs, linking to the run page. It reads `automation.listRunsForSystem` (post-filtered per automation, so team-scoped readers only see automations they can read) and is only shown when there is something to see.
  - Shared "add the first X" empty state for configurable hub tabs: `SystemTabMetadata.emptyState` (title, description and an `actionId` naming a `SystemActionsSlot` entry as the call to action, gated by that action's own access check). Health checks and SLOs declare it, so a manager never sees a blank tab.
  - Breadcrumb names the system's group (Systems > group > system; the first group by browse order) through the new `useBreadcrumbInsert` hook. (Not breaking, new in 1.0: `PageContextController` gained a required `setInsertedCrumbs`.)
  - `?kind=maintenance` on the Incidents tab scrolls to and focuses the Maintenance section.
  - The hub's banner status now comes from triage on the backend too: `catalog.getSystemSituation` uses the system's triage group status when the caller may read it (contributors keep per-environment statuses and stay in charge when triage has no opinion or is denied). `SystemHubPlatformClients` gained `triage`; `SituationStatusSource.read` now receives `clients` and may return `null`.
  - The Assistant receives a one-line situation summary (status, open incident, breaching SLOs) with the page subject (`PageSubject.summary`, `ChatPageSubject.summary`).

- fe5dedc: System page polish. The "Depends on" rail rows show how long each upstream has been down ("down for 12 m"). `automation.listAutomations` takes an optional `systemId`, the Automations list filters on `?system=` (alias `?systemId=`) with a removable chip, and the Automations tab links to it. The Dependencies tab gets an empty-state call to action that opens the add form, gated on the dependency create capability. The group crumb links to the Systems list filtered with `?group=`, lists further groups in a "+N" popover (`PageCrumb.more`), and inserted crumbs sit right after "Systems" on deeper routes.
- fe5dedc: Add the welcome tour: a per-person side panel of short chapters that say what the signed-in user can do, with a Home welcome card, a "new for you" prompt for features that became usable for them, a Help menu entry and assistant support (`tour.listMyChapters`). Every verdict (chapters, steps, actions) is derived from the contract and includes team-scoped access (team grants, creator grants, system inheritance), not just global rules. Each plugin contributes its own chapter; `check:tour` fails CI when a listed route has none. Replaces the Getting started checklist on Home with a First steps chapter.
- fe5dedc: The automation editor now builds on the shared step editor components in `@checkstack/ui`. Steps can be moved with Move up / Move down buttons and by keyboard, moves are announced to screen readers, and the Add dialog is the shared `StepTypePicker`. No change to saved automations.
- fe5dedc: The platform frontends stop naming the plugins that contribute to them.

  BREAKING CHANGES:

  - `@checkstack/satellite-frontend`: `KNOWN_SATELLITE_CAPABILITIES` is removed and `toCapabilityBadges` takes `{ capabilities, described }`. Labels and explainers of advertised agent capabilities now come from the handlers that serve them.
  - `@checkstack/satellite-backend`: `SatelliteCapabilityRouter` gains `listAdvertisedCapabilities()`.
  - `@checkstack/status-page-frontend`: `PublicIncidentDetailView` and `PublicMaintenanceDetailView` are no longer exported; use `PublicEventDetailHost` (`kind` + `id`).

  Additive: `SatelliteCapabilityHandler.advertises` and the `satellite.listCapabilityDescriptions` procedure; the outcome `noun` (`defineOutcome`, `TriggerOutcomeInfo.noun`) replaces the editor's `entityKind.includes("incident")` branch (the incident outcomes declare `noun: "incident"`); `PublicEventDetailSlot` lets a plugin contribute a public detail page for its own item kind. api-snapshots (automation, satellite) were regenerated (additive).

### Patch Changes

- fe5dedc: Per-automation run routes honour team grants (`manageCapability`).
- fe5dedc: The Integrations and Script packages pages open read-only for holders of the read rule (nine script-packages getters relaxed from manage to read; no secret is returned, the registry token is exposed only as `hasAuthToken`). Write controls are gated with procedure-derived verdicts (`useGatedMutation` / `useProcedureAccess`). Automation "Run now", telemetry test and rotate buttons and gitops sync follow their new operate and credential rules.
- fe5dedc: `DataTable` gains `fixedLayout`, which sizes columns from each column's `headClassName` width instead of the cell contents, so tables stacked one per group line up. The automations list uses it, so its columns no longer change width from one group to the next.
- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: Refuse changes to automations, SLOs, satellites, dependencies and anomaly settings that are managed in Git, also over the API and for the assistant. Before, such a change stayed although the file said something else. The dependencies and the anomaly settings of a system that is managed in Git belong to its file.
- fe5dedc: Keep existing automations working after the upgrade.

  - An automation that is longer than the limits for new ones still loads and runs. Before, one of them made the whole list fail.
  - A deleted automation that came from a webhook subscription is no longer created again at every start.
  - An unknown time zone in a condition is reported when you save, instead of the automation never running.
  - Passwords and tokens of existing steps move to the secret storage ten minutes after the start, so an older instance that still runs can use them until it stops.
  - An automation that came from a webhook subscription delivers every event again: it now uses `parallel` with up to 1000 runs at the same time instead of `single`. One that you gave a waiting step or a mode per context keeps its mode.

- fe5dedc: The automation editor no longer loses edits:

  - A save from the YAML mode that is blocked keeps the YAML you wrote, and placeholders you filled in there count as filled in.
  - The settings under "Advanced" are saved from the YAML mode too, and Discard goes back to the last saved version.
  - What you change while a save runs stays marked as unsaved. A new automation cannot be changed while it is created.
  - Clearing the description clears it (`updateAutomation` takes `description: null`).

  "Run now" starts the trigger you chose, also when the triggers have no ids.

  `useEditorForm`: `markSaved(value)` takes the value that was sent.

- fe5dedc: The list of automations shows and searches all automations, not only the first 100, in a fixed order by name. The runs of an automation can be loaded past the first 50.

  `useCachedAllPages` updates the cached answer of a `useAllPagesQuery`.

- fe5dedc: Config forms save what you see:

  - Form data bodies keep `{{ }}` templates, and their values are encoded when the request is sent, with the new template filter `urlencode`. A template saved in the form data editor before was sent as plain text: open the step or check and change the body once to repair it. Update your satellites before you change the form data body of a check that runs on them: an older satellite does not know the filter. A body such as `progress=100%` no longer breaks the form.
  - The JSON, YAML and XML editors insert template references that exist when the automation runs (`artifacts.x`, not `artifact.x`).
  - JSON that does not parse, or has the wrong shape (a number where a text belongs), blocks the save instead of quietly keeping the old value.
  - Several ids can be typed with commas into a resource field whose picker is not loaded.
  - A choice that depends on another field (a Jira project of a connection) is cleared when you change that field and the new list does not have it.

  `JsonField` takes `onInvalid` and `storedSecretPaths`, `DynamicOptionsField` takes `allowsUnlisted`.

- fe5dedc: An open editor stays on the page when a background refresh fails, for example while the server restarts. It was replaced by an error before, and what you had typed was lost. The same holds for the settings of a system and of a log, metric or trace stream, for a half-written update of an incident or maintenance, for a secret you are replacing, and for a dependency you are editing. The page says that what it shows could not be refreshed and offers to try again.

  What you type in the settings of a system or in your profile while a save is running stays an unsaved edit. It was thrown away or shown as saved before.

  Plugins: set `keepOnError: true` next to `gcTime: 0` on a read that seeds a form. `useEditorForm` does it for you. The failure of the last refresh stands in `refreshError` of the ready read. `QueryBoundary` shows it; elsewhere use the new `RefreshFailedNotice` of `@checkstack/ui`.

- fe5dedc: Some fields changed what you typed while you typed it:

  - The value of a health rule takes decimals. Typing 99.9 stored 999.
  - The phrases of a spoken answer can hold spaces and commas.
  - A numeric condition of an automation stays "below" while you replace its number.

  `useTextDraft` keeps the typed text of an input whose stored value is a number or a list.

- fe5dedc: Name the automation in the breadcrumb on its editor, Runs and Artifacts pages instead of the generic "Automation", and show system references inside an artifact's data by the system's name, linked to its page.
- fe5dedc: The 'Test this step' panel shows the dry-run summary and the exact payload, request or before/after change a step would use.
- fe5dedc: The system picker of a state condition no longer switches to the text field for a known system while the systems are still loading. The list of system ids in "Set this run's system" accepts a new line again.
- fe5dedc: The automation editor no longer greets a brand-new draft with red errors. Field, trigger, condition and action errors appear only after the field or card was touched or after a save attempt (which reveals them all and focuses the first). The save-blockers button reads "N things to finish before saving" until then, then becomes a warning. Placeholders are prefixed "e.g." and `Input`/`Textarea` placeholders render in italic so they never look like entered values. `ActionCard` exposes `data-has-errors`.
- fe5dedc: Lay out the automation editor's Metadata card as three labelled rows (General, Execution, Concurrency) so related fields sit together and line up. "Enabled" is now a field the height of an input that says whether the automation runs or is paused, and the service-account explanation is a one-line hint instead of a large box.
- fe5dedc: Add the contracts for outcome triggers and conditions over a target of systems.

  - `@checkstack/automation-common`: `TargetSchema` (systems, groups, environments, teams, exclude), `TriggerBehaviorSchema`, `ConditionMatchSchema`; triggers accept optional `target` and `behavior`; a new `outcome` condition variant; `TriggerInfo.outcome` describes outcome triggers. New read procedures `searchTargetOptions` and `previewTarget` find target ids and show which systems a target matches.
  - `@checkstack/automation-backend`: new `automationOutcomeExtensionPoint` and `automationTargetProviderExtensionPoint` with their registries (outcomes over an unknown entity kind are dropped with an error log), the pure `resolveTarget` / `matchTargetMembership` resolver, and the `searchTargetOptions` / `previewTarget` handlers. Outcome triggers and outcome conditions are not live yet: a definition that uses a trigger `target` / `behavior` or an `outcome` condition fails validation with a message saying so.
  - `@checkstack/automation-frontend`: the condition editor recognises an `outcome` condition instead of treating it as a system state condition.

- fe5dedc: Testing a step or a script with the data of a past run now uses the same shape as a real run: `artifacts.<actionId>.<name>` for step results, and `var` is filled from the run's variables while the run is in progress.
- fe5dedc: Saving an automation no longer refuses on stale server validation: only fresh field errors and unfilled template placeholders block before the authoritative validation call, so adding a trigger and saving straight away works.
- fe5dedc: A run that waits for the run before it, or was canceled while it waited, is no longer described as started: the run lists show "Not started", the run page says that it has not started, and the assistant's run tools give no start time for it.
- fe5dedc: Fix the automation editor crashing when you switch from YAML to Visual while the YAML parses to something that is not a definition (for example a half-typed `:`). The switch, Save and Run now are refused with "YAML is invalid" instead.
- fe5dedc: Reads of global-only procedures are gated on their own contract (`useGatedQuery`), so a caller without the global rule, such as a team member whose access comes from team grants, no longer fires a guaranteed 403 (the anomaly feed on the Systems page was one). The Systems list is gated on `listSystems`, so a team member with a grant on a system opens the list of the systems they can read, and the system badges (health, incidents, maintenance) read their bulk data through each procedure's own gate, so team-owned systems show their health instead of "No data".
- fe5dedc: Small buttons, chips, presets and switches keep their compact look on phones and tablets instead of growing into tall boxes, and text links that stand alone are now as easy to tap as buttons.

  For plugin authors, `@checkstack/ui` has three new classes: `touchTargetSmall` and `touchTargetTiny` for a small control with a border or fill, and `standaloneLinkClass` for a text link outside a sentence.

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

- fe5dedc: Data tables no longer squeeze their columns on narrow screens. A `DataTable` column declares its width as data (`width: "14rem"`) instead of a `w-*` class, and the table derives a minimum width from it: declared widths plus at least 12rem for every flexible column. Below that width the table scrolls sideways. This covers fixed-layout tables and tables with a truncating column, which could otherwise collapse a column to one word per line or to nothing. On the automations list, the Triggers, Mode and Updated columns now show from `md` up.
- fe5dedc: Remove dead frontend code and unused dependencies, and move the hand-rolled system pickers to `ResourcePicker`.

  - Helpers and components only tests or stories used are deleted, along with about 90 unused package dependencies.
  - `variant="outline"` buttons use `variant="secondary"`.
  - Stream system links, the status page environment filter, the wall-link system and team pickers and the automation state-entity picker are searchable `ResourcePicker`s. Stream links offer only the systems you may link, searched on the server.
  - Every global-only or type-scoped read goes through `useGatedQuery`, so a team-scoped user no longer triggers a request that always returns 403 (automation editor registries and templates, status page widget types, secrets, platform notification defaults, trace stream picker, dashboards, telemetry source types and bindable streams).

- fe5dedc: `DialogContent` gains `flush` for edge-to-edge dialogs. It drops the padding and the body's focus-ring gutter, which previously hung outside a `p-0` dialog. The automation Add trigger / Add step dialog no longer resizes when a long event description is highlighted (the list and the detail pane each scroll inside a fixed-height row) and no longer scrolls sideways. The command palette and the dashboard panel editor no longer clip 8px off each side of their content.
- fe5dedc: `Badge` renders a `span`, so it is valid inside a paragraph or a heading. It looks the same as before.

  BREAKING CHANGES:

  - `Badge` no longer takes `as`. Remove the prop; it always renders a `span`.

- fe5dedc: Every picker uses `null` for "nothing selected", so the state of one picker fits the next.

  BREAKING CHANGES:

  - `ResourcePicker`, `DateTimePicker` and `ConnectorTypePicker` in `@checkstack/ui` take `null` instead of `undefined` while nothing is selected, and `ResourcePicker` and `DateTimePicker` report it the same way in `onChange`.
  - `ScopedResourcePicker` in `@checkstack/auth-frontend` does the same when it picks one resource.
  - The wall-link environment and target pickers (`WallLinkEnvironmentPickerProps`, `WallLinkTargetPickerProps`) take and report `null`.

- fe5dedc: Reads and writes of the plugin client have Checkstack's own types. The library that keeps the cache is an implementation detail now, so a new major of it does not break a plugin. Caching, retries and invalidation work as before.

  BREAKING CHANGES:

  - `useGatedQuery` and the other gated reads take `GatedReadOptions` instead of TanStack Query's options: `keepPrevious: true` replaces `placeholderData`, `signalScope: "plugin"` replaces `meta: signalScopeMeta`, a `refetchInterval` function gets the last answer instead of the query object, and `retry` only accepts `false`.
  - `useMutation` takes `MutationProcedureOptions` and returns `MutationResult`, without the fields only TanStack Query knows.
  - `@checkstack/frontend-api` no longer exports `useQueryClient`, `QueryClient`, `QueryClientProvider`, `AppQueryClient`, `retryRead` and `retryReadOnMount`. Refresh another plugin's reads with `usePluginQueryInvalidation()`, and change a cached answer with `client.<procedure>.useCachedRead(input)`.
  - `renderPlugin()` returns `refetchAll()` instead of `queryClient`.

- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: Every link from the app to the docs is built by one helper, and a guard checks that its page and heading exist. The links behave the same for operators: the docs are served by every instance at `/checkstack/`, on the operator's own domain, and the "Which image do I need?" and "Learn more" links of the satellite dialog, the custom-domain link of the status page builder and the field-help "Learn more" links now open that same-origin copy (the docs of the running version) instead of the public site. Nothing needs to be done when upgrading.

  Plugin authors: `docsPath({ slug, anchor? })` takes an object and a slug from `APP_DOC_SLUGS` (it took the slug as a plain argument); `docsUrl({ slug, anchor? })` is the absolute address on the public docs site, for text read outside the app (also available as `@checkstack/common/docs-links`). A field help `docsPath` (`x-help`) now holds the value of `docsPath(...)` (a same-origin `/checkstack/...` path) instead of a path below the docs root, and the field-help link no longer opens the public site. `bun run check:docs-links` fails when a docs link is written by hand or points at a page or heading that does not exist.

- fe5dedc: Plugin-defined ids no longer show as labels. The automation list no longer carries the trigger's event id (`automation.interval`) as a tooltip, and a trigger's collapsed card no longer prints it in its summary (the title already shows the trigger's display name). The secrets backend connection test names the backend by its label instead of its id. The Backstage "Client ID" help text no longer quotes the app-config path. The API reference is marked as an identifier area, since procedure names are its content.

  The E2E id-leak guard no longer reads a domain-qualified key such as `backstage.io/oidc-sub` as a plugin id, and `seedOncePerWorker` (with a repo guard) stops a spec's `beforeAll` seeding twice in one worker.

- fe5dedc: Replace the two options-resolver slots with `field.resource` and the one `OptionsResolverSlot`. Config fields that hold the id of a system, health check, incident, maintenance, dependency or stream now render the caller-scoped resource picker, so a picker only offers what the signed-in user may read and keeps a selection that is no longer visible. User, trace service and span, log pattern and variable, metric name and label, and automation state lists are typed `defineOptionsResolver` references contributed once through `OptionsResolverSlot`; the health-check editor hands them the strategy config as form host values. Stored configs are unchanged.

  BREAKING CHANGES:

  - `AutomationOptionsResolverSlot` and `AutomationOptionsResolverContext` are removed from `@checkstack/automation-common`. Contribute options lists through `OptionsResolverSlot` (`@checkstack/frontend-api`); entity link builders take `AutomationEntityLinkContext`. `AUTOMATION_STATE_ENTITY_OPTIONS_RESOLVER` is now a `defineOptionsResolver` reference.
  - `HealthCheckConfigOptionsResolverSlot` and `ConfigOptionsResolverContext` are removed from `@checkstack/healthcheck-frontend`. Contribute through `OptionsResolverSlot` and read the strategy config from `hostValues`.
  - `CATALOG_SYSTEM_OPTIONS_RESOLVER`, `HEALTHCHECK_CONFIGURATION_OPTIONS_RESOLVER`, `INCIDENT_OPTIONS_RESOLVER`, `MAINTENANCE_OPTIONS_RESOLVER`, `DEPENDENCY_OPTIONS_RESOLVER` and the stream `*_STREAM_OPTIONS_RESOLVER` constants are removed. Declare the field as `field.resource({ type, action })` or `"x-resource": { type, action }` with the owner's resource type.
  - The other stream resolver constants (`TRACESTREAM_SERVICE_OPTIONS_RESOLVER`, `LOGSTREAM_PATTERN_OPTIONS_RESOLVER`, `METRICSTREAM_METRIC_NAME_OPTIONS_RESOLVER`, ...) are now `defineOptionsResolver` references; use `.id` in a raw `"x-options-resolver"` hint.
  - `STREAM_OPTIONS_RESOLVER` is no longer exported from `@checkstack/tracestream-backend` and `@checkstack/logstream-backend`, nor `PATTERN_OPTIONS_RESOLVER` from `@checkstack/logstream-backend`.

- fe5dedc: "Check an event" works for every trigger when you pick a system.

  Incident and maintenance triggers always answered that the system "has nothing that this trigger could check", because the system's id was used as the id of the incident. The check now looks at the newest incident, maintenance window, anomaly or SLO of the system, and its messages name the system instead of showing an id. The editor also says "maintenance window", "anomaly" and "SLO" where it said "system".

  BREAKING CHANGES:

  - Every automation outcome must declare `latestInstanceFor({ systemId, environmentId })`. Return the entity id to check for a system, or `undefined` when there is none.

- fe5dedc: Systems and checks are up, degraded or down in every text. Triggers, conditions, activities, SLO texts, templates and the descriptions of check types no longer say "healthy" or "unhealthy". Stored values and ids are unchanged.

  The menu, the tabs and the links all say "Logs, metrics and traces".

- fe5dedc: Layout and wording fixes.

  - Problem pages: the timeline uses the width it has.
  - The dependency list is as long as its content on small phones; it was cut off.
  - Automation templates: categories with one template share a row.
  - Picking an element for a browser check: on a touch screen the hint says "Tap an element to pick it." instead of talking about a mouse.

- fe5dedc: "Open run" in the list of an automation's artifacts stays on one line.
- fe5dedc: "Ask the assistant" in the automation editor names the automation in its message instead of showing its id. When the list of secrets cannot be loaded, Secrets no longer also warns about one incomplete column.
- fe5dedc: The automations list shows its search and filters only once there is an automation, and an empty list of runs looks like the other empty lists.
- fe5dedc: Notifications, automations and settings use the words of the pages.

  - A health check notification says "down", like the pages, instead of "unhealthy".
  - The runs list shows "Down", "Degraded" or "Up" for a health event instead of the raw value.
  - The notification of a failing automation explains a known error in plain words; the raw text stays on the run.
  - Quiet hours and daily summaries show their times like the time fields do, for example "10:00 PM".
  - A run says "1 step worked".
  - A new connection no longer tells you how to keep a stored secret.
  - The step "Update system metadata" says what it is for, and an automation without steps says what to add.

- fe5dedc: The fields of the automation editor line up again: Group, with its line of help, no longer sits lower than Name and Description. The owning team picker is now a field like every other one, with its help line above the control.
- fe5dedc: Build hand-made forms from `Label`, `FormRow` and `FormGrid` so side-by-side fields line up (shared control height, subgrid tracks): raw `<label>` elements, hand-rolled two-column grids, per-control `h-*` classes and native `<datalist>` inputs are replaced. The oncall time zone field is now a searchable picker and the HTTP header name field a suggestion input.
- fe5dedc: No false all-clear anywhere: every list, card, Home section, system hub tab, dashboard panel and picker now tells "no items" apart from "failed to load" (an error with retry) and from "not allowed" (nothing is shown, and no call is made). An empty result that is filtered to your teams says "No X you can see" instead of claiming nothing exists, and every slot contribution declares the procedures it reads so it never shows up for a caller who cannot read its content.
- fe5dedc: Fix test and result surfaces found in a browser pass.

  - `extractErrorMessage` never returns a blank string. An error with an empty message (an SMTP connect refused on both `::1` and `127.0.0.1`) now falls back to its inner errors, cause or code, so a failed notification test shows why.
  - The notification channel card shows a failed test even when the channel returns a blank error.
  - Telemetry "Test connection" hides its verdict once the tested config is edited.
  - The pattern builder labels its samples "Example matches (3 of 6)" when there are more matches than samples.
  - Result viewer headers wrap the summary onto its own line in a narrow panel instead of truncating it to one letter.
  - A templated JSON body (`{ "title": {{ x | json }} }`) reopens in the JSON editor, not as plain text.
  - "Test this step" is shown for actions with a multi-type body, such as the webhook.
  - `createAutomation` and `updateAutomation` reject a step config that breaks its action's schema, listing every issue, as `validateDefinition` reports it.

- fe5dedc: Use the new prop names of `@checkstack/ui`. No change in look or behavior.
- fe5dedc: The last pages follow the shared patterns.

  - All settings pages use one card style and two widths.
  - Lists that scrolled sideways on a phone become cards: systems in the catalog, systems of a health check, results of an automation, wall links, search statistics and error codes. The details of a result open in a dialog.
  - Everything that could not be loaded says so in the same words and offers "Try again".
  - The settings page "Search and navigation statistics" is now called "Search statistics", so its name fits the sidebar.
  - A page opened by its address starts at the top.

- fe5dedc: The "SLO breached" problem records the measured availability over the window in its evidence (optional, so problems opened earlier still render) and its summary, and the problem page shows it next to the target. `renderProblemEvidence` in `@checkstack/test-utils-frontend` renders a problem kind's evidence renderer the way the problem page does; every kind's renderer now has a test, and a repository guard fails when a kind has no renderer, the renderer is not registered or it has no test.
- fe5dedc: Fix horizontal overflow on phones: the environment picker shows only its icon below the `sm` breakpoint so the top bar fits at 375 px, and the system Overview, automation editor and status-page builder grids no longer let a wide child push the page past the screen edge.
- fe5dedc: Fix the bottom of every page sitting under the browser toolbar on phones. On Firefox for Android (and other mobile browsers) the last row of a page, such as Home's "Customize home", was hidden behind the browser's bottom toolbar and the system gesture bar and was hard to reach. The app, kiosk, sign-in and status-page screens now size to the visible viewport instead of the full-height one, the page reaches under the system bars and keeps its content and the bottom bars (save footer, toasts, drawers, the Test panel) clear of them, and the loading screen matches. Desktop layout is unchanged.
- fe5dedc: Stop showing a record's raw id where its name belongs. Fallbacks such as `name ?? id` now show "Unknown person", "Unknown system", "Unknown stream" and similar wording, job and trace ids that must stay visible render through `IdText`, and a few labels that quoted an id (for example "Run 1a2b3c4d" and "Clean up <namespace>") now use plain words.
- fe5dedc: Settings shell: every settings page is registered through a settings descriptor.

  - `createFrontendPlugin({ settings: { pages, sections } })` registers settings pages (`sectionLayout: "tabs" | "stack"`) and sections contributed to another plugin's page (with a lazy `load`, rendered by `SettingsContributedSections`, or owning their own route).
  - New hooks `useSettingsPage()` and `useSettingsSectionShown(id)`; new `SettingsPageLayout` and `SettingsSection` in `@checkstack/ui`.
  - The settings shell renders a left navigation with search over pages, sections and fields, grouped into Personal, Organization and Platform.
  - The command palette's settings results link sections as path segments (`/settings/<page>/<section>`).
  - `command-backend` registers the descriptors of host-owned pages without a backend plugin (Developer tools, Plugins).
  - `RESERVED_MOUNTS["/settings"]` drops `infrastructure` and adds `queue`, `logstream`, `metricstream` and `tracestream`.

  Not breaking relative to 0.x: `SettingsPageLayout`, the settings descriptors and `RESERVED_MOUNTS` are new in 1.0; the `/settings` list above is the final state.

- fe5dedc: Remove the deprecated `pillToneStyles` table and the `useAnimatedNumber` hook.

  BREAKING CHANGES:

  - `@checkstack/ui` no longer exports `pillToneStyles` or `useAnimatedNumber`. For status colours, map a `StatusPillTone` to its Porcelain status kind with `pillToneKind` and read `statusKindStyles[kind].text` / `.fill`, or render `StatusPill` / `StatusBadge`. `StatusPillTone` and `pillToneKind` stay. `neutralToneStyle` is also removed (see the sentence-case sweep changeset).

  Every core consumer now reads the Porcelain status tokens. Accent stripes that had already been flattened to a neutral rule are dropped where they carried nothing (public status page event cards, the automation run header). The status page's `severityStripeClass` helper is removed.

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

- fe5dedc: Light-mode status contrast: `border-strong` now reaches 3:1 on every surface (light #87887F, dark #6A7077) and status words use the `-text` tokens (`text-status-down-text`). A new `themes.contrast.test.ts` parses `themes.css` and fails when a status text token is below 4.5:1 or `border-strong` below 3:1 on any surface.

  Upgrade notes (not a breaking change to any package API):

  - `border-strong` is darker in both themes (secondary borders), which breaks pixel-exact visual comparisons.

- fe5dedc: Porcelain visual-rule cleanup (new eslint checks): Class-only Porcelain cleanup: tinted primary fills on the slider track, dynamic option selection and user menu become neutral tokens; terminal warning symbol is plain text; documented the colour-input default. Eyebrow labels on AI cards are sentence case at normal tracking. Field override editor labels are sentence case at normal tracking. HTTP method tokens are marked monospace. Editor eyebrow labels are sentence case at normal tracking. Incident detail section heading is sentence case at normal tracking. Metric detail section labels are sentence case at normal tracking. Footer text no longer uses an emoji. Execution panel warning no longer uses an emoji glyph. OAuth shared-target warning no longer uses an emoji. Achievement badges and the milestone feed use lucide icons instead of emoji, labels are sentence case, and streak flames use status tokens. Getting started card uses a neutral surface instead of a tinted primary fill. Selected states use neutral hover fills instead of tinted primary fills. Lock banner uses a neutral surface instead of a tinted primary fill. Pattern chips and selected rows use neutral fills instead of tinted primary fills. Upcoming maintenance panels drop the hand-rolled shadow. Banner uses rounded-lg and the legend dot uses a neutral token.
- fe5dedc: List the problem triggers (Problem opened, escalated, flapping, recovered, closed) on the Outcomes tab of the automation editor's Add trigger dialog, under Problems, instead of under Advanced: events.

  A trigger definition can now declare `pickerGroup: "outcomes"` (surfaced as the optional `TriggerInfo.pickerGroup` from `listTriggers`) so its plugin, not the editor, decides that a plain trigger belongs with the outcomes. Such a trigger is offered as a trigger only, never as a condition, and is hidden while a target is picked on the Outcomes tab. The docs search index reflects the updated automation, problems and extending-automation pages.

- fe5dedc: The platform imports its own names from the `/host` entries of the shared packages, and the code examples in the API documentation compile against the current API.
- fe5dedc: Call flow editor: the canvas fits its content instead of leaving an empty band, and the Tidy up and Fit view buttons are icon-only so the toolbar no longer wraps. On-call escalation policies call the script picker "Call flow" and name the current default flow. Test panels and the AI step say "event data" instead of "trigger payload".
- fe5dedc: Second plain-language and layout pass: the call flow list names the owning team ("Team: Payments", "Default for Payments") and wraps long names, a call step that loops back to itself reads "Repeats this step" instead of drawing a box around the card, flow editor units sit beside their fields, the problem list is a card and the language switch is labelled, the On-call pages empty state offers to set up an escalation policy (the page and its menu entry are now "On-call pages"), skill chips say "Built-in" and what a skill is used by, the assistant's example prompts wrap on phones, the automation event data scrolls instead of clipping, and the Artifacts state filter matches the Runs filter.

  The voice provider settings view now lists which secret fields hold a stored value (`storedSecretFields`), so a fresh SIP provider no longer claims a password is already stored. The notifications inbox shows unread conversations next to the total, styles its action links as links and no longer paints the delete button red on every card.

- fe5dedc: Plain-language pass over automation, integrations, notifications, the assistant, on-call and voice, from the pre-release visual QA.

  - Phone providers (SIP, Twilio) and the OpenAI-compatible connection are grouped into sections with plain labels and help; protocol fields sit under "Advanced". Settings validation messages are plain sentences.
  - Notification channel setup shows the real Acknowledge button address with a Copy button instead of a plugin-id placeholder. Failed sends use one shared wording (`egressErrorText`), so a DNS or connection failure never reaches a person as `getaddrinfo ENOTFOUND`.
  - Email: the SMTP username is a plain field instead of a masked secret. A data migration (version 3) decrypts the stored username; nothing is lost. `@checkstack/backend-api` exports `withDecryptedField` for such migrations.
  - Automation run detail: readable timestamps, no `trigger.payload` or step-id jargon, a breadcrumb that names the automation. Editor summaries read as sentences.
  - On-call: unified timeline order and time format, readable time zones, clearer escalation labels, the page notification says "View on-call page" and never falls back to a raw system id.
  - Voice: call script preview describes steps in words, "step" replaces "node", settings sections are reachable through tabs.
  - Assistant: labeled change mode, a "Connect an AI provider" action when no connection exists, "Assistant skills" title.
  - American English throughout ("canceled", "organization", "behavior").

- fe5dedc: Harden regular expressions against polynomial ReDoS (CodeQL js/polynomial-redos). Every regex that could backtrack super-linearly on long user or external input (chat titles, template spans, filter expressions, markdown links and tags, email checks, GitHub `Link` headers, YAML comment lines, syslog and log-number parsing, update messages, stack frames, RCON status lines, Telegram markdown, base64 padding and slugs) is rewritten as an equivalent linear regex or a small scanner. Results are unchanged for the input each call site receives; each rewrite is pinned against the original regex by differential tests and guarded by a timing test on a long adversarial input.

  `@checkstack/common` adds `trimChars`, `trimCharsStart`, `trimCharsEnd` (linear trimming of a character set) and `replaceMarkdownLinks` (a linear `[label](target)` replacer). `@checkstack/usage-reporting-common` adds linear stack-frame helpers (`lineColumnTailStart`, `lastLineTerminatorBefore`, `isRegexWhitespace`, `isLineTerminator`).

- fe5dedc: Opening a health check run keeps the run history as it was: its filters, page, date range and scroll. Routes that render one page now share a page component (the shell reuses it for routes that pass the same `load`), so moving between them no longer remounts it; the runs list also keeps its page in the URL. Tab strips that overflow get scroll chevrons and scroll sideways with the mouse wheel, and the result viewer shows numbers without floating-point noise (`407.4`, not `407.3999999999995`).
- fe5dedc: A configuration saved before a limit was tightened keeps working and can be saved again. Before, a health check whose timeout was above the new 10 minute limit failed every run after the upgrade, and other over-limit settings logged "save the config to fix" on every read while the save was refused.

  - A limit applies to new values only. A run, a delivery and an automation step use the stored value; an edit is refused only for the field that was changed to something above the limit. The same holds for a manifest in a Git repository that nobody touched.
  - New in `@checkstack/common` (and re-exported by `@checkstack/backend-api`): `parseConfigUpdate`, `isUnchangedStoredValue`, and `Versioned.validateUpdate`, `validateStored` and `parseStrictUpdateAssumingV1`. `parseStoredConfig` also tolerates a stored fraction of a field that is an integer now.
  - `prepareConfigSubmit`, `useConnectorSetup` and `useSchemaFormSections` in `@checkstack/ui` take the saved config as `stored`.
  - `validateDefinition` takes an optional `automationId`, the automation being edited.

- fe5dedc: A page shows at most two navigation columns and one tab row.

  - `@checkstack/ui`: `EditorBody` hides the section index when an editor has fewer than three sections (`shouldShowSectionIndex`, `MIN_SECTIONS_FOR_INDEX`); editors with three or more sections look exactly as before. `SettingsPageLayout` no longer renders the page's section tabs on a sub-route of the page (the role editor under Teams and access). `EditorSectionIndex` carries `data-nav-column`.
  - Queue, Cache and Developer tools replace the second tab row inside their page tabs with a segmented control (job state, entry sort, API view, snippet language).
  - Every `<aside>` and `<nav>` now says what it is with `data-nav-column` or `data-nav-ok`, enforced by `scripts/nav-columns-tagged.test.ts`.

- fe5dedc: App shell follow-ups.

  - Starred rows can be reordered by dragging a handle or by keyboard (Space, arrow keys, Space); rows jump instead of sliding under reduced motion.
  - Starred and Recent systems show a status glyph (health-check plugin, `NavItemDecoratorSlot`). (Not breaking, new in 1.0: `NavItemDecoratorContext` gained a required `siblingIds` field; one shared bulk read serves every row.)
  - The command palette lists Recent first when the query is empty (new `PaletteResultsSlot`, filled by the navigation plugin).
  - The right panel opens as a sheet on narrow screens, and a panel can declare `accessRule` in its `ShellRightPanelSlot` metadata; the Assistant toggle, shortcut and panel now appear only for users who may use the assistant.
  - `listStarred` and `listRecent` only return resources the caller can still read (read access is checked per resource type through the new `ResourceResolver.readAccessRuleId`). (Not breaking, the navigation plugin is new in 1.0: resource items whose type has no registered resolver, or whose resolver sets no `readAccessRuleId`, are no longer returned. Catalog systems, dashboards, incidents and maintenances set it.)
  - Removed duplicated "Back to ..." / "All ..." links that repeated the breadcrumb on the log, metric and trace stream detail pages, provider connections, automation edit and run detail.

- fe5dedc: Move hand-rolled panels, chips, toggles, disclosures, tables, error text and pickers in the automation, voice, AI assistant and on-call screens onto the shared `@checkstack/ui` components for a consistent look. On-call page timelines and details now show times in the configured display time zone instead of the browser zone, and automation run and list times use the shared relative-time component.
- fe5dedc: Shared UI kit gaps closed and their workarounds removed. `@checkstack/ui`: `SegmentedControl` (plain single choice) is a real radio group (`role="radiogroup"`/`radio`, one tab stop, arrow keys) with a per-option `ariaLabel`; `ListboxOption` is keyboard reachable and operable (click, Enter, Space), takes `trailing`, `onHover`, `multiline` and `managedFocus`; `FormError` gets `live={false}` for error values in table cells; `OptionCardGroup` gets an `action` mode, `descriptionAs` and keeps a group whose value matches none of its cards tabbable; `Chip` gets `tone`, a non-toggle `onClick` (popover trigger) and forwards its ref and props; `Subheading` takes `id` and `tabIndex`; `Panel` can render as `article`; `RadioGroupItem` takes `id`; `Disclosure` takes `disabled`; `DropdownMenuItem` takes `ariaLabel`; `Button variant="link" size="inline"` is inline-flex when it holds an icon; new `RowButton` for list rows that are one button. Call sites in the command palette, automation, secrets, health checks, catalog, dashboards, logs, voice, tips, triage, the maintenance and announcement editors now use them. Maintenance window labels and the announcement schedule summary render in the display time zone, and the UI-kit guard now also scans plain `.ts` logic modules for date-fns formatting and hard-coded locales.
- fe5dedc: Wide tables are easier to scroll sideways. Every table scrolls inside the new `TableScroller`: its horizontal scrollbar sticks to the bottom of the screen while the table continues below, the scroll area can be focused and scrolled with the arrow keys, and an edge line shows that more columns are hidden. `Table` takes an optional `scrollLabel` that names the scroll region.
- fe5dedc: Mark the catalogue id in the item picker as `kind="key"`.
- fe5dedc: The sidebar shows a chevron on the active group too (group toggles use `useDisclosure`, so `aria-expanded` and `aria-controls` are real) and the active group can be folded for the current visit. Three settings pages no longer repeat their title in a section card (Announcements, Secrets, Wall links). A sortable dashboard table header is a real button with `aria-sort`, and the automation "Continue on error" toggle is a labelled checkbox. Every other clickable `div`/`tr`/`span` is either operable from the keyboard or carries a `clickable-ok:` justification, enforced by `bun run check:disclosure`.
- fe5dedc: UI sweep fixes. Incidents, Maintenance, Systems, Systems > Groups and Environments, Automations, Dashboards, SLOs and Installed plugins offer their "create" action once: the empty state carries it and the page header no longer repeats it (and the empty state's copy now matches the header's: "Report incident", "Schedule maintenance", "Add system", "Add group", "Add environment"). The system "System status" banner keeps one link when its incident reference and its "Open INC-1" button went to the same place. The metric browser no longer says "N series series". Automation groups the user folded stay folded across refetches and filters (the accordion is controlled, no data key). An open trace is read from `?trace=`, so browser Back and Forward open and close it. Disclosure toggles of notification threads, channel settings, query editors and log rows report `aria-expanded`; the mobile cards of a system's incidents and maintenance and of automations are keyboard-operable `ClickableCard`s; the automation records section no longer puts a link inside `<summary>`.

  `@checkstack/test-utils-frontend` adds `disclosureContract` (the behavioural contract of every fold: real `aria-expanded`, one click is one toggle, a way back, focus stays, the state survives a re-render with new data), `expectNoDuplicateActions` / `findDuplicateActions` (no two controls in one landmark share an accessible name or an href; also exported from the Playwright entry) and re-exports `fireEvent`. `bun run check:disclosure` fails on a literal `aria-expanded`, a single Accordion without `collapsible` and an Accordion with a `key`.

- fe5dedc: Lists, links, buttons and settings pages look and read the same everywhere:

  - Lists have the same columns in the same order, one pencil and one red bin, "Any status" in filters, "Search incidents" in search boxes and a count above the list. A list that is all a page shows has no card around it.
  - Links are blue and underlined. No text is smaller than 12px.
  - Settings pages end with one "Save changes" button, off until something changed.
  - The environment switch in the top bar shows only on pages where it changes something.

- fe5dedc: Drop `@checkstack/*` dependencies the package never imports (evidence renderers now use `FactList` from `@checkstack/ui` instead of `@checkstack/problems-frontend`). A repo-wide guard keeps unused workspace dependencies from coming back.
- fe5dedc: Every switch has a name, the health-check notification default saves itself, and picked rules warn before they fail.

  - `Toggle` now requires an accessible name: `aria-label`, `aria-labelledby` or an `id` that a `<label htmlFor>` points at (new `aria-labelledby` prop). The switches that had none (strategy cards, script packages, automation dwell, rate, stop and wait options, anomaly settings, telemetry sources) are named after their visible text.
  - Settings > Health checks: the single notification default is a switch that saves on change (no "Save defaults" button) and reads "Do not notify when a system gets better but is not yet healthy" instead of "Suppress de-escalation notifications". `SettingsForm` gains an `autoSave` prop for this: it saves every valid change at once and renders no save bar (`SchemaForm` accepts `saveBar="none"`).
  - Rules: an empty number value shows the placeholder "number" instead of "0", so a new rule no longer reads as "Status code is 0". Picking a number from a response body or output (a counter such as `uptime`) adds a note that it will likely change between runs.

- fe5dedc: The automation editor shows "General" once, the dependency map legend starts collapsed, a value in a test result opens its rule popover on the first click, and a dialog's sticky footer covers the bottom padding.
- fe5dedc: `useUnsavedChangesGuard` returns `markSaved()`. Editors call it after a successful save, so creating an incident opens it without a "Discard changes?" prompt, and scheduling maintenance opens the new window.
- fe5dedc: Automation outcomes take optional `keywords` (synonyms users search for), served on `OutcomeInfo` and shown to the assistant as "Also called"; outcome descriptions are one plain sentence. The automation editor leads with General, keeps execution and concurrency under a collapsed Advanced card, and shows definition issues only after a save attempt on a new automation.
- fe5dedc: One status per system and one status vocabulary.

  - An incident never improves a down system: checks fold into an incident only when it is at least as bad, and the system hub combines the triage verdict with the measured check health, so Home, the Systems list and the system page agree.
  - Triage counts a source as checked for a team user holding a grant on any object of its type, so Home no longer says their own team's checks are not visible.
  - Status words come from `STATUS_WORD` everywhere (Up, Degraded, Down, ...), including the Home summary strip ("21 up") and the catalog, incident and automation labels.
  - A fresh install's Home says there are no systems yet and links to Systems instead of "All systems healthy"; `ProblemsList` gains `emptyVariant` ("state" or "line").
  - Home's task strip uses as many columns as it has tasks and each linked task names its action ("Open the failed run").

- fe5dedc: Lists name what they hold, so a search or filter without a match says "No incidents match" and offers "Clear filters" instead of claiming that there are none yet. Lists without a row no longer show a search box. A system filter that hides every incident or maintenance window can be removed from the same place, and the view switch of the on-call alerts sits above the list it changes. An SLO that no longer exists says "SLO not found".
- fe5dedc: Forms and editors say what they need and leave your data alone.

  - After a failed save every empty field says what to enter or choose, and the save bar names the first one and goes there. Before that nothing is red.
  - Opening a record no longer shows it as changed, and nothing is written until you save. This also covers records that were saved before a setting existed.
  - A field that may stay empty shows "Optional" after its label, once, in the same way everywhere.
  - Sign-in, registration, password and profile forms report a missing or wrong value in red text under the field, not in the browser's own message.

- fe5dedc: Detail pages show the status next to the name and the main button at the right: "Resolve" for an incident and "Complete" for a maintenance moved into the header. Pages of missing objects say what is missing and lead back to its list. The "New" button of the log, metric and trace streams, the assistant skills and the health checks is in the page header, and only in the empty state while the list is empty. Texts that send you to a settings page are links. `ResourceOwnerBadge` takes `empty`, the text to show when no team owns the object; the page of a secret says "No owning team" instead of nothing.

  BREAKING CHANGES:

  - `AccessRequestHint` was removed from `@checkstack/auth-frontend`. A closed page says itself which right opens it and whom to ask.

- fe5dedc: Links are blue and underlined without hovering. Status labels use `StatusBadge`, and long values wrap at a space where they can. On a phone, the incident and maintenance cards show Resolve and Complete as labeled buttons and keep Delete in the menu. Buttons that open a menu show a chevron. Run steps and test calls name their kind and status in words.
- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

- fe5dedc: Buttons that open a page are real links now, not a button inside a link. A keyboard stops at them once instead of twice.
- fe5dedc: Every button that opens the assistant says "Ask the assistant", and the service it uses is an "AI connection" everywhere. The built-in skills and the assistant's docs index use the same words.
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
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
  - @checkstack/ai-common@1.0.0
  - @checkstack/auth-frontend@1.0.0
  - @checkstack/secrets-frontend@1.0.0
  - @checkstack/auth-common@1.0.0
  - @checkstack/automation-common@1.0.0
  - @checkstack/ai-frontend@1.0.0
  - @checkstack/integration-common@1.0.0
  - @checkstack/script-packages-frontend@1.0.0
  - @checkstack/gitops-frontend@1.0.0
  - @checkstack/problems-common@1.0.0
  - @checkstack/tips-common@1.0.0
  - @checkstack/template-engine@1.0.0

## 0.14.3

### Patch Changes

- Updated dependencies [664bcd2]
  - @checkstack/auth-frontend@0.20.0
  - @checkstack/auth-common@0.21.0
  - @checkstack/catalog-common@2.10.2
  - @checkstack/gitops-frontend@0.8.8
  - @checkstack/script-packages-frontend@0.5.9

## 0.14.2

### Patch Changes

- f47e471: Reorganize the sidebar by task and give each feature a single entry.

  - The sidebar sections are now **Monitoring** (Catalog, Health Checks, SLOs, Dependency Map), **Response** (Incidents, Maintenances, Status pages, Announcements), **Telemetry** (Log / Metric / Trace Streams, Sources), **Automation & AI**, **Settings**, **Platform** (now including Satellites) and **Developer** (now including API Documentation and the Kind Registry). The separate Documentation section is gone; the external **Docs** link sits at the bottom of the sidebar.
  - **Incidents** and **Maintenances** each have ONE entry instead of a "view" and a "Manage ..." entry. The page shows the management table to users who can manage (globally or via a team grant) and the read-only overview to everyone else. **SLOs** has one entry (the dashboard), whose "Manage SLOs" link is now shown only to users who can manage SLOs. The `/incident/config`, `/maintenance/config` and `/slo/config` URLs keep working.
  - Exactly one sidebar entry is highlighted: the longest nav path matching the URL, so a feature's entry stays active on its sub-pages.
  - **Platform** and **Developer** start collapsed; the section containing the current page expands automatically, and an explicit expand/collapse is remembered per browser (new storage key, so earlier collapse choices reset once).
  - `@checkstack/frontend-api` exports `NavGroups`, `NAV_GROUP_ORDER` and `NAV_GROUPS_COLLAPSED_BY_DEFAULT`. **BREAKING CHANGE (sidebar grouping):** the old section names "Workspace", "Reliability", "Automation" and "Documentation" are no longer canonical; a third-party plugin still using them renders in its own section after the built-in ones. Switch `nav.group` to a `NavGroups` constant.

- Updated dependencies [422a2c4]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [4df3788]
- Updated dependencies [f47e471]
  - @checkstack/ai-common@0.8.0
  - @checkstack/ui@1.36.0
  - @checkstack/auth-common@0.20.0
  - @checkstack/auth-frontend@0.19.0
  - @checkstack/frontend-api@0.20.0
  - @checkstack/gitops-frontend@0.8.7
  - @checkstack/script-packages-frontend@0.5.8
  - @checkstack/secrets-frontend@0.4.7
  - @checkstack/catalog-common@2.10.1
  - @checkstack/automation-common@0.12.1

## 0.14.1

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
- Updated dependencies [49cf0c7]
- Updated dependencies [114acf5]
- Updated dependencies [49cf0c7]
- Updated dependencies [4a4dce4]
- Updated dependencies [9a881b7]
  - @checkstack/auth-common@0.19.0
  - @checkstack/common@0.25.0
  - @checkstack/catalog-common@2.10.0
  - @checkstack/automation-common@0.12.0
  - @checkstack/ai-common@0.7.0
  - @checkstack/integration-common@0.10.0
  - @checkstack/auth-frontend@0.18.0
  - @checkstack/ui@1.35.0
  - @checkstack/frontend-api@0.19.2
  - @checkstack/gitops-frontend@0.8.6
  - @checkstack/script-packages-frontend@0.5.7
  - @checkstack/secrets-frontend@0.4.6
  - @checkstack/template-engine@0.5.1
  - @checkstack/signal-frontend@0.3.10

## 0.14.0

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

- f99ca21: Trigger filters get a condition builder and immediate autocomplete.

  - **Fix:** the trigger `filter` and `wait_for_trigger` `filter` fields only offered suggestions after typing `{{`, yet reject `{{ }}` as invalid. They now autocomplete bare payload paths as soon as the field is focused or typed into, and never insert `{{ }}`.
  - **New:** filters are edited as conditions by default: pick a payload field (the list opens immediately), an operator (equals, does not equal, is one of, is none of, contains, does not contain, less/greater than, is set, is not set) and a value. Value inputs follow the field's schema (dropdowns for enums and booleans, number inputs for numbers). Conditions combine with "all" or "any".
  - The builder writes an ordinary bare expression, so the stored definition / YAML / GitOps shape is unchanged. Existing filters load into the builder when they fit it; anything else (nested groups, field-to-field comparisons, other filters) opens in the **Expression** tab and is kept verbatim.
  - A `wait_for_trigger` filter's field list now comes from the awaited event's payload, which is the only scope it is evaluated against.
  - `@checkstack/template-engine`: new `contains` filter (`value | contains(needle)`): substring match for strings, membership for arrays, `false` (never an error) for anything else.
  - `@checkstack/ai-backend`: regenerated docs index for the condition builder and `contains` filter documentation.

### Patch Changes

- b946952: Remediate fixable dependency vulnerabilities and two CodeQL findings.

  - Bump `better-auth` and `@better-auth/*` to the 1.7.x line containing the fix for GHSA-r4xp-prcw-77qf, plus `react-router`, `hono`, `fast-xml-parser`, `tar` (v8), `happy-dom` (v21) and `minimatch` (v11). New or raised security overrides: `cross-spawn`, `glob`, `ws`, `minimatch`.
  - Better Auth 1.7.3+ reverted the 1.7.0-1.7.2 account `issuer` schema. `auth-backend` migration `0013` follows the upstream upgrade guide: it drops the `(issuer, account_id)` unique index, makes `issuer` nullable (kept for rolling-deploy safety), and adds a `(provider_id, account_id)` unique index. No user action is needed; the migration runs automatically on startup.
  - The plugin tarball reader moved to the tar 8 `entries()` API, which also caps the decompression ratio of uploaded tarballs.
  - The OAuth `state` signing key is now derived from the deployment secret with HKDF. OAuth connect flows that are in flight during the upgrade (10 minute window) must be restarted.
  - Auth settings change detection compares the serialized settings directly instead of hashing them.

- adeafe0: Reference what an earlier run produced for the same entity.

  When a run has a context key (the entity its trigger is about: a system, an incident, a Jira issue), `artifacts.<actionId>.<name>` is now pre-filled at run start, and in the pre-run conditions gate, with the newest artifact that action produced for the same context key in an earlier run of the automation. In-run results still overwrite it. A lifecycle automation can therefore resolve, in the "issue closed" run, the incident its "issue created" run opened: `{{ artifacts.incident.incident.incidentId }}`, with no search and no hand-copied ids. Runs without a context key are unchanged.

  The automation editor's variable scope now also lists producers that are not upstream of the cursor (another `choose` branch), marked "From an earlier run for the same <context>". New `ArtifactStore.findLatestPerAction` (one `DISTINCT ON` query per run start, served by the existing context lookup index). `automationTemplateExtensionPoint` is now exported from `@checkstack/automation-backend` so plugins can contribute templates as documented.

  State and scale: the seeded values are read from the shared `automation_artifacts` table at run start, so every pod sees the same earlier-run artifacts.

  Editor support for referencing artifacts:

  - Every artifact row in the autocomplete and the **fx** picker, down to the leaf fields, names its source step: _From step "Create Incident" in this run_, or _... in an earlier run for the same issue_.
  - The inline autocomplete (`TemplateValueInput`) now shows the highlighted item's description below the list, instead of only in a hover tooltip.
  - A producing step's card shows its reference (`create → artifacts.open_incident`), and trigger cards show their `id`.
  - `DynamicForm` labels a field with its JSON-schema `title` (zod `.meta({ title })`) when present. `JsonSchemaPropertyCore` gained `title`.

  New trigger hook `projectPayload(payload, config)`: hook-backed triggers can shape the run's `trigger.payload` per automation after `evaluateConfig` passed. A throw skips the firing.

- adeafe0: Add Jira issue-lifecycle automation triggers.

  `integration-jira-backend` now watches Jira projects referenced by enabled automations. `issue_lifecycle` is one trigger for an issue's whole lifecycle: you configure the filter once, and the run gets `trigger.payload.lifecycle` (`opened` / `updated` / `closed`). It also fires six fine-grained triggers: `issue_created`, `issue_matched` (an issue starts matching the filter, e.g. a label was added), `issue_updated` (a change on an issue that matched before and still matches), `issue_unmatched` (it stops matching: a label was removed, it was closed with "exclude Done", it moved to another project, or it was deleted), `issue_status_changed` and `issue_deleted`. Started matching / updated / stopped matching never fire for the same change. Each trigger filters by connection, project and optional components and labels ("Stichwörter"). Its context key is per issue, so one automation can open an incident when an issue starts matching and resolve that same incident when the issue stops matching.

  Changes are detected by a cluster-wide recurring poll (every 60s) that uses timezone-safe relative JQL and diffs against a new `jira_issue_snapshots` table (with a per-watch `jira_poll_cursors` cursor). It needs no Jira-side webhook and works when Jira cannot reach Checkstack. The first watch of a project baselines existing issues silently. Deletions are detected by a sweep that re-fetches known issues by id every 10 minutes (Cloud `issue/bulkfetch`, Data Center `/search` with `validateQuery: warn`); a moved issue is diffed by the same sweep. A ready-made "Mirror Jira issues as incidents" automation template (one `issue_lifecycle` trigger, step `open_incident`) opens, updates and resolves one incident per matching issue. Trigger config fields have friendly titles ("Jira connection", "Project", "Components", "Labels", ...). A new component picker resolver (`componentOptions`) and a paged sync search were added to the Jira client.

  State and scale: the cursor and snapshots live in the plugin's own Postgres tables (identical on every pod). The poll runs as one recurring queue job, with a per-watch advisory lock against overlapping ticks. The watch set is read from the shared `automations` table on every tick.

  Platform additions (non-breaking):

  - `automationTriggerConfigsRef` (automation-backend): a read-only service listing the trigger declarations of enabled automations by event id. Lets a polling trigger derive what to watch.
  - Triggers can declare `connectionProviderId` (like actions). It is exposed on `TriggerInfo`, and the automation editor now resolves `x-options-resolver` dropdowns in trigger config forms through the provider's connection bridge.

- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [adeafe0]
- Updated dependencies [e05cf0f]
- Updated dependencies [adeafe0]
- Updated dependencies [b946952]
- Updated dependencies [b946952]
- Updated dependencies [f99ca21]
  - @checkstack/script-packages-frontend@0.5.6
  - @checkstack/auth-common@0.18.0
  - @checkstack/catalog-common@2.9.0
  - @checkstack/ui@1.34.0
  - @checkstack/automation-common@0.11.0
  - @checkstack/auth-frontend@0.17.0
  - @checkstack/gitops-frontend@0.8.5
  - @checkstack/secrets-frontend@0.4.5
  - @checkstack/common@0.24.1
  - @checkstack/template-engine@0.5.0
  - @checkstack/ai-common@0.6.9
  - @checkstack/frontend-api@0.19.1
  - @checkstack/integration-common@0.9.12
  - @checkstack/signal-frontend@0.3.9

## 0.13.5

### Patch Changes

- Updated dependencies [34f82c1]
  - @checkstack/ui@1.33.2
  - @checkstack/auth-frontend@0.16.4
  - @checkstack/gitops-frontend@0.8.4
  - @checkstack/script-packages-frontend@0.5.5
  - @checkstack/secrets-frontend@0.4.4

## 0.13.4

### Patch Changes

- @checkstack/script-packages-frontend@0.5.4

## 0.13.3

### Patch Changes

- Updated dependencies [68ef4b2]
- Updated dependencies [c972254]
  - @checkstack/ui@1.33.1
  - @checkstack/auth-common@0.17.1
  - @checkstack/auth-frontend@0.16.3
  - @checkstack/gitops-frontend@0.8.3
  - @checkstack/script-packages-frontend@0.5.3
  - @checkstack/secrets-frontend@0.4.3
  - @checkstack/catalog-common@2.8.4

## 0.13.2

### Patch Changes

- Updated dependencies [c83d0d1]
  - @checkstack/ui@1.33.0
  - @checkstack/auth-frontend@0.16.2
  - @checkstack/gitops-frontend@0.8.2
  - @checkstack/script-packages-frontend@0.5.2
  - @checkstack/secrets-frontend@0.4.2

## 0.13.1

### Patch Changes

- Updated dependencies [c38551f]
  - @checkstack/ui@1.32.0
  - @checkstack/frontend-api@0.19.0
  - @checkstack/auth-frontend@0.16.1
  - @checkstack/gitops-frontend@0.8.1
  - @checkstack/script-packages-frontend@0.5.1
  - @checkstack/secrets-frontend@0.4.1
  - @checkstack/catalog-common@2.8.3

## 0.13.0

### Minor Changes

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
- Updated dependencies [88f4333]
  - @checkstack/auth-frontend@0.16.0
  - @checkstack/common@0.24.0
  - @checkstack/auth-common@0.17.0
  - @checkstack/automation-common@0.10.3
  - @checkstack/ui@1.31.0
  - @checkstack/frontend-api@0.18.0
  - @checkstack/gitops-frontend@0.8.0
  - @checkstack/script-packages-frontend@0.5.0
  - @checkstack/secrets-frontend@0.4.0
  - @checkstack/ai-common@0.6.8
  - @checkstack/catalog-common@2.8.2
  - @checkstack/integration-common@0.9.11
  - @checkstack/template-engine@0.4.13
  - @checkstack/signal-frontend@0.3.8

## 0.12.8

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

- be74b01: Move every table's filters into the table itself

  The earlier migration unified how filter controls are BUILT but left several
  rendering above their table as a detached bar, justified by the filtering
  running server-side. That justification was wrong: where the narrowing runs says
  nothing about where the control belongs, and a bar floating above a card reads
  as unrelated to the list under it.

  Now in the table's own bar:

  - **Incidents** and **maintenances** - the Status column declares `filterValue`,
    so the control sits with the column it filters. The selection still narrows
    the list query, which is what actually reduces the fetch; the column filter
    re-applying it over already-scoped rows is a harmless no-op.
  - **Automation run history** - same, with the status pills.
  - **Health-check list** - search, strategy and status move onto their columns.
    The assigned-system control has no row to read (selecting a system swaps the
    data source, which is what makes the catalog's per-system link work without
    health-check grants), so it rides in as a control-only facet.
  - **Health-check drawer** - the run-status control moves into the runs table.

  `DataTable`'s `facets` now accepts a control WITHOUT a row accessor, rendered but
  not applied. That is what lets a server-applied dimension stay in the table's bar
  instead of forcing a second bar onto the page.

  Fixes a trap the move exposed: with server-side filtering an empty `data` means
  either "none exist" or "none match", and three of these pages rendered their
  onboarding empty state either way - automation's run history replaced the whole
  table, taking the filter controls with it, so a filter matching nothing could not
  be cleared. Each now suppresses its `emptyState` while a filter is active and
  offers a "no matches, clear filters" state instead.

  Three surfaces deliberately keep an external bar, each narrowing more than one
  list: the catalog toolbar (a browse grid plus three manage tabs), the automation
  list (one table per accordion group), and the health-check drawer's source
  control (it scopes the charts as well as the runs). The history detail page's
  list is not a `DataTable` at all.

- be74b01: Let you search the incident, maintenance and automation lists

  These three management lists had their search box switched off, on the
  assumption that you find a record by status rather than by typing its name. That
  was wrong: every one of them shows a title or name column, and none of the
  underlying queries paginate, so the full set is already in the browser and there
  was nothing to gain by withholding search.

  - **Incidents** gain a search box and a **severity filter**. Severity had a
    column and a sort but no filter, so "show me the criticals" needed reading the
    whole table. Its options are ordered by impact, matching how the column sorts;
    deriving them would have sorted alphabetically as critical / major / minor.
  - **Maintenances** gain a search box.
  - **Automations** gain a search box. It is page-level rather than table-level
    because that list renders one table per group - a table-owned box would only
    ever search its own group, so a match inside a collapsed group could never
    surface. Filtering ahead of the grouping also makes groups with no match
    disappear instead of leaving a wall of empty accordions.

  All three searches match the title/name AND the second line the row renders (a
  description, or the group label), so a search matches the words you can actually
  see on the row.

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
  - @checkstack/ui@1.30.0
  - @checkstack/auth-frontend@0.15.0
  - @checkstack/script-packages-frontend@0.4.18
  - @checkstack/gitops-frontend@0.7.9
  - @checkstack/secrets-frontend@0.3.17
  - @checkstack/auth-common@0.16.0
  - @checkstack/frontend-api@0.17.0
  - @checkstack/catalog-common@2.8.1

## 0.12.7

### Patch Changes

- 6c8b36b: Annotate two deliberate effect-based state mirrors with the
  `checkstack/no-state-seed-in-effect` lint rule: the automation edit page's
  YAML-tab mirror of the visual editor's `definition`, and the theme toggle's
  mirror of the global resolved theme. Both are one-way mirrors of values the user
  never edits directly, so they are safe exceptions to the rule. Comment-only - no
  runtime behavior change.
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
  - @checkstack/auth-frontend@0.14.0
  - @checkstack/catalog-common@2.8.0
  - @checkstack/frontend-api@0.16.1
  - @checkstack/gitops-frontend@0.7.8
  - @checkstack/secrets-frontend@0.3.16
  - @checkstack/common@0.23.0
  - @checkstack/script-packages-frontend@0.4.17
  - @checkstack/ai-common@0.6.7
  - @checkstack/automation-common@0.10.2
  - @checkstack/integration-common@0.9.10
  - @checkstack/template-engine@0.4.12
  - @checkstack/signal-frontend@0.3.7

## 0.12.6

### Patch Changes

- Updated dependencies [56af572]
- Updated dependencies [56af572]
  - @checkstack/ui@1.28.2
  - @checkstack/auth-frontend@0.13.6
  - @checkstack/gitops-frontend@0.7.7
  - @checkstack/script-packages-frontend@0.4.16
  - @checkstack/secrets-frontend@0.3.15
  - @checkstack/ai-common@0.6.6
  - @checkstack/auth-common@0.14.0
  - @checkstack/automation-common@0.10.1
  - @checkstack/catalog-common@2.7.3
  - @checkstack/common@0.22.0
  - @checkstack/frontend-api@0.16.0
  - @checkstack/integration-common@0.9.9
  - @checkstack/signal-frontend@0.3.6
  - @checkstack/template-engine@0.4.11

## 0.12.5

### Patch Changes

- Updated dependencies [6540703]
  - @checkstack/ui@1.28.1
  - @checkstack/auth-frontend@0.13.5
  - @checkstack/gitops-frontend@0.7.6
  - @checkstack/script-packages-frontend@0.4.15
  - @checkstack/secrets-frontend@0.3.14

## 0.12.4

### Patch Changes

- Updated dependencies [4568dcc]
- Updated dependencies [4568dcc]
- Updated dependencies [a74fa01]
- Updated dependencies [a74fa01]
- Updated dependencies [4568dcc]
- Updated dependencies [a74fa01]
- Updated dependencies [d00e099]
  - @checkstack/ui@1.28.0
  - @checkstack/auth-frontend@0.13.4
  - @checkstack/frontend-api@0.16.0
  - @checkstack/catalog-common@2.7.3
  - @checkstack/gitops-frontend@0.7.5
  - @checkstack/script-packages-frontend@0.4.14
  - @checkstack/secrets-frontend@0.3.13
  - @checkstack/ai-common@0.6.6
  - @checkstack/auth-common@0.14.0
  - @checkstack/automation-common@0.10.1
  - @checkstack/common@0.22.0
  - @checkstack/integration-common@0.9.9
  - @checkstack/signal-frontend@0.3.6
  - @checkstack/template-engine@0.4.11

## 0.12.3

### Patch Changes

- Updated dependencies [5e704cd]
  - @checkstack/ui@1.27.0
  - @checkstack/frontend-api@0.15.0
  - @checkstack/auth-frontend@0.13.3
  - @checkstack/gitops-frontend@0.7.4
  - @checkstack/script-packages-frontend@0.4.13
  - @checkstack/secrets-frontend@0.3.12
  - @checkstack/catalog-common@2.7.2

## 0.12.2

### Patch Changes

- Updated dependencies [bd41130]
- Updated dependencies [bd41130]
- Updated dependencies [b80160a]
  - @checkstack/ui@1.26.1
  - @checkstack/auth-common@0.14.0
  - @checkstack/frontend-api@0.14.2
  - @checkstack/auth-frontend@0.13.2
  - @checkstack/gitops-frontend@0.7.3
  - @checkstack/script-packages-frontend@0.4.12
  - @checkstack/secrets-frontend@0.3.11
  - @checkstack/catalog-common@2.7.1

## 0.12.1

### Patch Changes

- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
- Updated dependencies [43e4484]
  - @checkstack/catalog-common@2.7.0
  - @checkstack/ui@1.26.0
  - @checkstack/frontend-api@0.14.1
  - @checkstack/auth-frontend@0.13.1
  - @checkstack/gitops-frontend@0.7.2
  - @checkstack/script-packages-frontend@0.4.11
  - @checkstack/secrets-frontend@0.3.10

## 0.12.0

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

- f93ee7a: Fix a class of 403s where team-scoped managers were blocked from endpoints they
  needed. A repo-wide audit of every `instanceAccess: { global: true }` procedure
  found more instances of the same bug behind the health-check editor fix: an
  endpoint on a team-scopable resource type, gated so only the GLOBAL access rule
  (never a team grant) authorizes it.

  Automation: the editor utilities and catalogs (`validateDefinition`,
  `listTriggers`, `listActions`, `listArtifactTypes`, `listAutomationGroups`,
  `listAutomationTemplates`, `renderTemplate`, `testScript`) now use `typeScoped`
  so a team-scoped automation manager can author without the global rule. The run
  endpoints (`listRuns`, `getRun`, `cancelRun`, `getRunScopeForReplay`) are scoped
  to their parent automation via `parentScope` on `automationId`; `getRun`,
  `cancelRun`, and `getRunScopeForReplay` now take the owning `automationId`
  (always available in the run URL/editor) and the handler filters the run fetch by
  it, so a run id cannot be paired with a foreign automation the caller happens to
  hold a grant on. The two migration-admin endpoints stay `global: true` (genuine
  platform-admin actions).

  Health check: `validateConfiguration` (editor deep-validate) and
  `getPlatformNotificationDefaults` (fetched on every assignment-editor mount) move
  to `typeScoped`. The paired WRITE `setPlatformNotificationDefaults` stays
  `global: true` on purpose - it rewrites instance-wide defaults for every team, so
  a single team grant must not authorize it. Because that write stays global-only,
  the assignment editor's "Notification defaults" button is now gated on the global
  `configuration.manage` rule (`healthcheck-frontend`), so a team-scoped manager no
  longer sees an editor whose Save always 403'd.

  Anomaly: the anomaly settings panels embedded in the health-check editor
  (`updateAnomalyConfig` / `getAnomalyConfig` and `updateAnomalyAssignmentConfig` /
  `getAnomalyAssignmentConfig`) were authorized against the non-team-scopable
  `anomaly_feed` type (via `global: true` or an `idParam` that could never match a
  team grant), so a team-scoped manager who owns the check/system saw "Save
  Defaults" / "Save Exceptions" buttons whose Save always 403'd. They now
  `parentScope` on the owning health-check configuration (`healthcheck.healthcheck`)
  and catalog system (`catalog.system`) respectively, so managing the check/system
  authorizes reading and editing its anomaly settings. The frontend needed no
  change: those buttons were already disabled for non-managers, and the panels are
  only reachable inside the manager-gated editor. Also, the automation "New
  automation" template picker (`automation-frontend`) gated its page on the bare
  global manage rule; it now uses the create capability, so a team-scoped creator
  (whom the route already reveals the page to) is no longer shown a blocked page.

  Incident & maintenance: `removeLink` was `global: true` because its input carried
  only the link id. It now takes the owning `incidentId` / `maintenanceId`
  (mirroring `addLink`), authorizes per-instance via `idParam`, and the service
  scopes the delete by that parent id so a link cannot be removed by pairing its id
  with a different incident/maintenance the caller manages. The AI `removeLink`
  tools carry the parent id too.

  BREAKING CHANGES: `automation.getRun`, `automation.cancelRun`,
  `automation.getRunScopeForReplay`, `incident.removeLink`, and
  `maintenance.removeLink` now require a parent id (`automationId` /
  `incidentId` / `maintenanceId`) in their input. Endpoints previously gated by a
  global rule alone now also accept the owning team's grant; no endpoint became
  more permissive for a user who lacks both the global rule and a relevant team
  grant.

  Not team-scopable, so intentionally left `global: true` (verified by the audit):
  catalog environments, anomaly config, SLO list/streak/milestone reads and
  health-check history/stats (their read rules are public/default), and every
  hand-rolled HTTP route (global admin/infra or already team-aware).

### Patch Changes

- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
- Updated dependencies [f93ee7a]
  - @checkstack/common@0.22.0
  - @checkstack/frontend-api@0.14.0
  - @checkstack/auth-frontend@0.13.0
  - @checkstack/ui@1.25.1
  - @checkstack/catalog-common@2.6.3
  - @checkstack/automation-common@0.10.0
  - @checkstack/auth-common@0.13.0
  - @checkstack/ai-common@0.6.6
  - @checkstack/gitops-frontend@0.7.1
  - @checkstack/integration-common@0.9.8
  - @checkstack/script-packages-frontend@0.4.10
  - @checkstack/secrets-frontend@0.3.9
  - @checkstack/template-engine@0.4.11
  - @checkstack/signal-frontend@0.3.5

## 0.11.0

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

- Updated dependencies [b218e3e]
- Updated dependencies [b218e3e]
  - @checkstack/auth-frontend@0.12.0
  - @checkstack/gitops-frontend@0.7.0
  - @checkstack/ui@1.25.0
  - @checkstack/script-packages-frontend@0.4.9
  - @checkstack/secrets-frontend@0.3.8

## 0.10.3

### Patch Changes

- Updated dependencies [c55d7c6]
- Updated dependencies [c55d7c6]
  - @checkstack/ui@1.24.0
  - @checkstack/common@0.21.0
  - @checkstack/auth-frontend@0.11.3
  - @checkstack/gitops-frontend@0.6.8
  - @checkstack/script-packages-frontend@0.4.8
  - @checkstack/secrets-frontend@0.3.7
  - @checkstack/ai-common@0.6.5
  - @checkstack/auth-common@0.12.2
  - @checkstack/automation-common@0.9.2
  - @checkstack/catalog-common@2.6.2
  - @checkstack/frontend-api@0.13.2
  - @checkstack/integration-common@0.9.7
  - @checkstack/template-engine@0.4.10
  - @checkstack/signal-frontend@0.3.4

## 0.10.2

### Patch Changes

- Updated dependencies [faf98f5]
  - @checkstack/common@0.20.0
  - @checkstack/ui@1.23.0
  - @checkstack/secrets-frontend@0.3.6
  - @checkstack/ai-common@0.6.4
  - @checkstack/auth-common@0.12.1
  - @checkstack/auth-frontend@0.11.2
  - @checkstack/automation-common@0.9.1
  - @checkstack/catalog-common@2.6.1
  - @checkstack/frontend-api@0.13.1
  - @checkstack/gitops-frontend@0.6.7
  - @checkstack/integration-common@0.9.6
  - @checkstack/script-packages-frontend@0.4.7
  - @checkstack/template-engine@0.4.9
  - @checkstack/signal-frontend@0.3.3

## 0.10.1

### Patch Changes

- Updated dependencies [0cac684]
- Updated dependencies [0cac684]
  - @checkstack/auth-frontend@0.11.1
  - @checkstack/gitops-frontend@0.6.6
  - @checkstack/script-packages-frontend@0.4.6

## 0.10.0

### Minor Changes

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

- Updated dependencies [0d912a3]
- Updated dependencies [0d912a3]
- Updated dependencies [d9f4654]
- Updated dependencies [0d912a3]
- Updated dependencies [a07b375]
- Updated dependencies [d9f4654]
- Updated dependencies [d9f4654]
- Updated dependencies [e430fbe]
- Updated dependencies [eab80e3]
- Updated dependencies [259b93c]
- Updated dependencies [0d912a3]
- Updated dependencies [692fa18]
  - @checkstack/auth-frontend@0.11.0
  - @checkstack/ui@1.22.0
  - @checkstack/frontend-api@0.13.0
  - @checkstack/common@0.19.0
  - @checkstack/auth-common@0.12.0
  - @checkstack/catalog-common@2.6.0
  - @checkstack/automation-common@0.9.0
  - @checkstack/gitops-frontend@0.6.5
  - @checkstack/script-packages-frontend@0.4.5
  - @checkstack/secrets-frontend@0.3.5
  - @checkstack/ai-common@0.6.3
  - @checkstack/integration-common@0.9.5
  - @checkstack/signal-frontend@0.3.2
  - @checkstack/template-engine@0.4.8

## 0.9.3

### Patch Changes

- Updated dependencies [baf9b6e]
  - @checkstack/ui@1.21.0
  - @checkstack/auth-frontend@0.10.2
  - @checkstack/gitops-frontend@0.6.4
  - @checkstack/script-packages-frontend@0.4.4
  - @checkstack/secrets-frontend@0.3.4

## 0.9.2

### Patch Changes

- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
- Updated dependencies [defb97b]
  - @checkstack/catalog-common@2.5.0
  - @checkstack/common@0.18.0
  - @checkstack/ui@1.20.0
  - @checkstack/auth-frontend@0.10.1
  - @checkstack/ai-common@0.6.2
  - @checkstack/auth-common@0.11.2
  - @checkstack/automation-common@0.8.2
  - @checkstack/frontend-api@0.12.1
  - @checkstack/gitops-frontend@0.6.3
  - @checkstack/integration-common@0.9.4
  - @checkstack/script-packages-frontend@0.4.3
  - @checkstack/secrets-frontend@0.3.3
  - @checkstack/template-engine@0.4.7
  - @checkstack/signal-frontend@0.3.1

## 0.9.1

### Patch Changes

- 2e20792: Declare `sideEffects` (CSS-only) so bundlers can tree-shake these packages' barrel exports

  These packages now declare `"sideEffects": ["**/*.css"]` in their
  `package.json`. This lets a consuming bundle drop unused barrel re-exports
  instead of pulling a whole package's component graph when only one
  provider/hook is imported (e.g. importing `SessionProvider` no longer dragged an
  admin form). It is build metadata only - no runtime behavior change.

- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
- Updated dependencies [2e20792]
  - @checkstack/frontend-api@0.12.0
  - @checkstack/ui@1.19.0
  - @checkstack/auth-frontend@0.10.0
  - @checkstack/signal-frontend@0.3.0
  - @checkstack/ai-common@0.6.1
  - @checkstack/auth-common@0.11.1
  - @checkstack/automation-common@0.8.1
  - @checkstack/catalog-common@2.4.3
  - @checkstack/gitops-frontend@0.6.2
  - @checkstack/integration-common@0.9.3
  - @checkstack/script-packages-frontend@0.4.2
  - @checkstack/secrets-frontend@0.3.2
  - @checkstack/common@0.17.0
  - @checkstack/template-engine@0.4.6

## 0.9.0

### Minor Changes

- 748dc50: Fix automation expression fields and harden the Jira search action so actions are reliable to author.

  - **Expression fields reject `{{ }}` at save time.** `when` / `conditions` / a `condition` guard / `wait_until.condition` / a trigger or `wait_for_trigger` `filter` / `repeat.for_each|while|until` / `numeric_state.value` are BARE expressions and reference fields directly. Wrapping one in `{{ }}` (template syntax) used to pass validation and then throw a parse error at dispatch time. A new schema refinement (`collectExpressionDelimiterIssues`) now blocks the save (create / update / GitOps / editor) with a clear message. The misleading "Template returning truthy/falsy" schema descriptions are reworded to say "bare expression (no `{{ }}`)".
  - **Fixed three built-in templates** that wrapped their `when` condition in `{{ }}` (`ai-triage-file-jira-bug`, `jira-comment-transition-on-recovery`, `ai-severity-escalation`) and the webhook-subscription migration that emitted a `{{ }}`-wrapped `systemFilter` condition.
  - **The artifact-wiring validator now scans bare expression conditions**, not just `{{ }}` template spans, so a dropped `<artifactType>` segment (e.g. `artifacts.find.found` instead of `artifacts.find.issue_search.found`) is still caught in a `when` / `condition`.
  - **Jira `search_issues` correlation overhaul.** `statusCategory` is now a dropdown (`new` / `indeterminate` / `done`) instead of free text. A new `labels` filter (`labels in (...)`, AND of all labels) is the reliable way to find the ticket for a specific system, and the two Jira built-in templates now tag issues with a stable `checkstack-sys-<systemId>` label on create and search by it instead of fuzzy `summaryContains`. A search whose CONFIGURED filter renders empty now fails loudly instead of silently broadening to "every ticket in the project". Results are ordered `created DESC` so `firstIssueKey` is deterministic.
  - **Fixed `{{ }}` autocomplete hiding upstream artifacts in raw config fields.** The raw multi-type editor (used by Jira `summary` / `description` and every other `["raw"]` action-config field) matched its autocomplete query without trimming the leading space after `{{`, so typing `{{ arti` produced the query `" arti"`, which matched nothing — the popup emptied the instant a letter was typed and `artifacts.*` (and all other fields) never appeared. The query is now trimmed before matching (the autocomplete logic was extracted to a pure, unit-tested helper). This was most visible on an action nested in a `choose` branch, where upstream artifacts are exactly what you reference. The popup rows also now keep the distinguishing leaf segment (`…analysis.summary`) visible instead of end-truncating every deep path to an identical shared prefix.
  - **Editor UX: expression vs template is now visible.** `TemplateValueInput` gains a `mode` prop; in `expression` mode it shows a focus hint ("reference fields directly, without `{{ }}`") and an inline error the moment a `{{ }}` delimiter is typed, instead of failing only at save / run time. Every expression-field editor (conditions, trigger / `wait_for_trigger` filters, `repeat` for_each/while/until, `window.partitionBy`) now runs in expression mode, and their misleading "Filter template" / "Condition template" labels and `{{ }}` placeholders are corrected.
  - **AI assistant guidance corrected.** The `building-automations` doc (bundled into the AI docs index) no longer tells the model to wrap a condition in `{{ }}`.
  - **Jira provider docs corrected.** The setup help advertised a fabricated nested `payload.system.name`; platform events expose flat `systemId` / `systemName`, so the example payload and template-syntax snippet now use the real flat shape.

  BREAKING CHANGE: An automation definition that wrongly wrapped a condition / filter in `{{ }}` is now rejected on save. These definitions already failed at run time; re-save them with the braces removed (e.g. `artifacts.find.issue_search.found != true`).

### Patch Changes

- Updated dependencies [748dc50]
  - @checkstack/automation-common@0.8.0
  - @checkstack/ui@1.18.0
  - @checkstack/auth-frontend@0.9.1
  - @checkstack/gitops-frontend@0.6.1
  - @checkstack/script-packages-frontend@0.4.1
  - @checkstack/secrets-frontend@0.3.1

## 0.8.0

### Minor Changes

- 8cad340: feat: live run polling, optimistic automation toggle, and relative public-status freshness

  Implements three loading/feedback UX findings from the read-only review.

  - **Automation run detail goes live.** `RunDetailPage` now polls
    `getRun` every 2s while the run is `running`/`waiting` and stops the
    moment it reaches a terminal status, so a watched execution updates
    its status badge and step timeline without a manual reload. A subtle
    "Live" indicator shows in the header while polling.
  - **Optimistic automation enable/disable.** The per-row toggle on
    `AutomationListPage` now applies the documented optimistic pattern:
    `onMutate` cancels in-flight refetches, snapshots, and flips the row
    in the cache so the switch flips on click; `onError` rolls back from
    the snapshot and surfaces an error toast; `onSettled` invalidates to
    reconcile with server truth. The success toast is suppressed (the
    switch flip is the feedback), per `optimistic-updates.md`.
  - **Relative, visibly-live public-status freshness.** The public status
    page renders "Updated x ago" as relative time (was a static absolute
    timestamp) and ticks periodically so the wording stays honest. A small
    refresh dot pulses on each successful 60s refetch (gated behind
    `usePerformance().isLowPower`, falling back to a static dot on
    low-power devices). The "auto-updates every minute" copy is unchanged.

  BREAKING CHANGE: the automation enable/disable toggle no longer raises a
  "<name> enabled/disabled" success toast; the optimistic switch flip is now
  the sole success feedback (error toast retained on failure).

- 8cad340: Make data-dense tables mobile-friendly and align status colors with semantic tokens.

  - Migrated the remaining data-dense tables to the `ResponsiveTable` + `MobileCardList` dual-layout: catalog (Systems/Groups/Environments), incident config, maintenance config + system history, announcement management, notification delivery attempts, plugin manager (installed plugins + events), satellite list, automation list, healthcheck runs, OAuth applications, and the queue runtime panel. On viewports below `sm` these now render stacked cards surfacing the high-priority fields instead of an overflowing table. Genuinely narrow or runtime-diagnostic panels (cache runtime, healthcheck history, anomaly mute list) were intentionally left as plain tables.
  - Swapped hardcoded semantic status colors for design tokens (`text-warning`, `text-success`, `text-destructive`, `text-muted-foreground`) in GitOps provenance status, healthcheck editor warnings, dependency canvas node status, automation run-step status, queue runtime tone map, and script-packages settings. Chart-series literals, syntax/terminal palettes, and intentional brand accents (tips lightbulb, SLO streak flame ramp) were left untouched.
  - Extracted pure display/validation logic into sibling `.logic.ts` modules (SLO display + editor, maintenance editor + config summary, dependency display, incident sort + validation, gitops kind-registry YAML) so it can be unit-tested in isolation. These extractions are behavior-preserving.

- 8cad340: Explain why Save is disabled and guard against losing unsaved edits in the
  automation and health-check editors.

  - A greyed-out Save is no longer a dead end: both editors now render a
    "N issue(s) blocking" affordance next to the Save button. Opening it
    lists every blocker, and clicking one jumps to the offending field/section
    (the automation Name / Run-as fields or the visual definition editor; the
    health-check tree node that owns the issue). The existing validation logic is
    unchanged - the blockers are just surfaced and made actionable.
  - The first field of a fresh automation (Name) now auto-focuses so keyboard-first
    users can type immediately.
  - Both editors now use the shared `useUnsavedChanges` hook for unsaved-changes
    protection: a native prompt on tab close / refresh plus an in-app
    "Discard unsaved changes?" confirmation when navigating away mid-edit. The
    health-check editor's previous hand-rolled `beforeunload` listener is migrated
    to the shared hook; the automation editor gains dirty tracking and the same
    guard.

### Patch Changes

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
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
- Updated dependencies [8cad340]
  - @checkstack/auth-frontend@0.9.0
  - @checkstack/ai-common@0.6.0
  - @checkstack/ui@1.17.0
  - @checkstack/gitops-frontend@0.6.0
  - @checkstack/script-packages-frontend@0.4.0
  - @checkstack/secrets-frontend@0.3.0
  - @checkstack/common@0.17.0
  - @checkstack/auth-common@0.11.0
  - @checkstack/frontend-api@0.11.1
  - @checkstack/catalog-common@2.4.2
  - @checkstack/automation-common@0.7.1
  - @checkstack/integration-common@0.9.2
  - @checkstack/template-engine@0.4.6
  - @checkstack/signal-frontend@0.2.6

## 0.7.1

### Patch Changes

- Updated dependencies [b1a5f3c]
  - @checkstack/frontend-api@0.11.0
  - @checkstack/auth-frontend@0.8.1
  - @checkstack/catalog-common@2.4.1
  - @checkstack/gitops-frontend@0.5.9
  - @checkstack/script-packages-frontend@0.3.13
  - @checkstack/secrets-frontend@0.2.8
  - @checkstack/ui@1.16.2

## 0.7.0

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
  - @checkstack/ai-common@0.5.0
  - @checkstack/auth-common@0.10.0
  - @checkstack/auth-frontend@0.8.0
  - @checkstack/common@0.16.0
  - @checkstack/automation-common@0.7.0
  - @checkstack/catalog-common@2.4.0
  - @checkstack/ui@1.16.1
  - @checkstack/frontend-api@0.10.0
  - @checkstack/gitops-frontend@0.5.8
  - @checkstack/integration-common@0.9.1
  - @checkstack/script-packages-frontend@0.3.12
  - @checkstack/secrets-frontend@0.2.7
  - @checkstack/template-engine@0.4.5
  - @checkstack/signal-frontend@0.2.5

## 0.6.1

### Patch Changes

- @checkstack/script-packages-frontend@0.3.11

## 0.6.0

### Minor Changes

- 6005271: Add AI "skills" - reusable prompt templates for the chat assistant and the
  `ai_analyze` automation action. A skill bundles a system-prompt fragment, an
  optional starter prompt, and (for analyze) suggested output fields, tagged with
  the surfaces it targets.

  Skills come from two sources merged into one catalogue: builtin skills
  contributed by core/plugins via the new `aiSkillExtensionPoint`, and GLOBAL
  user skills authored by operators (new `ai_skill` table) and visible to everyone
  who can read skills. New access rules `ai.skill.read`, `ai.skill-create.manage`
  (a dedicated create permission), and `ai.skill.manage` (edit/delete, author-only
  with admin moderation) gate the feature - all default-on, admin-revocable.

  The chat composer gains a skill picker (its system prompt seeds the turn, its
  starter prompt seeds the message box); the `ai_analyze` action gains an optional
  `skillId` that seeds the system prompt, prompt (when blank), and output fields
  (when none) - explicit config always wins. A new "AI skills" settings page lets
  operators browse, view full details (prompts + output fields), publish, edit,
  and delete their global skills. Ships six builtin skills across chat and analyze.

  To support rich pickers, `@checkstack/ui`'s `DynamicForm` gains a `catalog`
  options style (`x-options-style: "catalog"`, with resolver options carrying an
  optional `description`) that renders a browsable modal of cards instead of a
  plain Select, and `@checkstack/backend-api` propagates the new annotation. The
  shared `PageHeader` now wraps a long subtitle beside its actions instead of
  letting them overlap.

- 748268c: Add an example-automation template catalogue. Creating a new automation now
  opens a picker (`/automation/new`) with curated, ready-to-use starting points
  grouped by category, plus a "Blank automation" option. Selecting a template
  seeds the editor (the operator still chooses a service account and saves).

  Templates are an extensible registry: external plugins contribute their own via
  the new `automationTemplateExtensionPoint`, exactly like actions / triggers /
  artifact types. Every registered template is validated against the LIVE
  trigger/action/artifact registries at server startup - a template that
  references a capability that is not installed is withheld with a console
  warning, and one whose definition no longer validates (interface drift) is
  withheld with a console error - so a template can never silently drift when an
  action, trigger, condition, or artifact interface changes.

  Ships five built-in templates spanning incident response and alerting
  (AI-triage-and-file-Jira-bug, close-Jira-on-recovery, AI-summarize-incident,
  page-on-call-on-sustained-degradation, AI-severity-escalation).

### Patch Changes

- Updated dependencies [4134ed9]
- Updated dependencies [6005271]
- Updated dependencies [748268c]
- Updated dependencies [4134ed9]
- Updated dependencies [079369a]
  - @checkstack/ai-common@0.4.0
  - @checkstack/ui@1.16.0
  - @checkstack/automation-common@0.6.0
  - @checkstack/auth-common@0.9.1
  - @checkstack/template-engine@0.4.4
  - @checkstack/gitops-frontend@0.5.7
  - @checkstack/script-packages-frontend@0.3.10
  - @checkstack/secrets-frontend@0.2.6
  - @checkstack/catalog-common@2.3.6

## 0.5.0

### Minor Changes

- ebef442: feat(ai): let the assistant resolve dynamic integration-action field values

  Integration action fields like Jira `create_issue`'s `projectKey`, `issueTypeId`,
  and `priorityId` are not free-form - their valid values come from the connected
  system (the editor renders them as cascading dropdowns via `x-options-resolver`).
  The AI assistant had no way to fetch those values, so it guessed, and propose-time
  validation never checked them - a fabricated `projectKey` only failed at runtime.

  - **New user-callable `integration.resolveConnectionOptions` RPC** (the non-admin
    counterpart of `getConnectionOptions`, mirroring `listConnectionSummaries`), so
    automation authors and the assistant can resolve a field's options without
    `integration.manage`. Returns option labels/values only.
  - **New `automation.resolveActionOptions` AI tool**: resolves a field's valid
    values live from the connection, the same source the editor dropdown uses. It
    is provider-agnostic (reads the field's resolver and `x-depends-on` from the
    action's own schema) and dependency-aware - for a cascade like `issueTypeId`
    (depends on `projectKey`), the model resolves the parent first and passes it in
    `dependencies`.
  - **Propose-time options validation**: `automation.propose` now checks every
    literal dynamic-option value against the live options for its connection
    (sourcing each field's dependency values from the same config so cascades
    resolve), flagging values the connection does not offer with guidance to call
    `automation.resolveActionOptions`. Templated values and fields with
    templated/absent dependencies are skipped; a resolver lookup failure is skipped
    rather than blocking, so transient provider flakiness never gates a proposal.

  - **Automation editor works for non-admins**: the editor's option-resolver
    bridge now calls the user-callable `listConnectionSummaries` /
    `resolveConnectionOptions` instead of the admin-gated `listConnections` /
    `getConnectionOptions`, so an automation author without `integration.manage`
    gets working connection pickers and cascading dropdowns instead of empty/
    forbidden ones.

  The resolver lookup and the dependency handling are factored into reusable
  helpers that work for any provider's `x-options-resolver` fields.

### Patch Changes

- Updated dependencies [ebef442]
- Updated dependencies [ebef442]
  - @checkstack/integration-common@0.9.0
  - @checkstack/automation-common@0.5.0
  - @checkstack/auth-common@0.9.0
  - @checkstack/catalog-common@2.3.5
  - @checkstack/script-packages-frontend@0.3.9
  - @checkstack/gitops-frontend@0.5.6

## 0.4.8

### Patch Changes

- Updated dependencies [c4bebbb]
  - @checkstack/integration-common@0.8.0
  - @checkstack/script-packages-frontend@0.3.8

## 0.4.7

### Patch Changes

- @checkstack/script-packages-frontend@0.3.7

## 0.4.6

### Patch Changes

- @checkstack/script-packages-frontend@0.3.6

## 0.4.5

### Patch Changes

- Updated dependencies [0626782]
- Updated dependencies [56e7c75]
- Updated dependencies [56e7c75]
  - @checkstack/auth-common@0.8.3
  - @checkstack/frontend-api@0.9.0
  - @checkstack/catalog-common@2.3.4
  - @checkstack/ui@1.15.1
  - @checkstack/common@0.15.0
  - @checkstack/automation-common@0.4.3
  - @checkstack/integration-common@0.7.3
  - @checkstack/gitops-frontend@0.5.5
  - @checkstack/script-packages-frontend@0.3.5
  - @checkstack/secrets-frontend@0.2.5
  - @checkstack/template-engine@0.4.3
  - @checkstack/signal-frontend@0.2.4

## 0.4.4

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
  - @checkstack/gitops-frontend@0.5.4
  - @checkstack/script-packages-frontend@0.3.4
  - @checkstack/secrets-frontend@0.2.4
  - @checkstack/signal-frontend@0.2.3
  - @checkstack/catalog-common@2.3.3
  - @checkstack/auth-common@0.8.2
  - @checkstack/automation-common@0.4.2
  - @checkstack/common@0.14.1
  - @checkstack/integration-common@0.7.2
  - @checkstack/template-engine@0.4.2

## 0.4.3

### Patch Changes

- Updated dependencies [ed251b6]
- Updated dependencies [968c12f]
  - @checkstack/ui@1.14.0
  - @checkstack/gitops-frontend@0.5.3
  - @checkstack/script-packages-frontend@0.3.3
  - @checkstack/secrets-frontend@0.2.3
  - @checkstack/auth-common@0.8.2
  - @checkstack/automation-common@0.4.2
  - @checkstack/catalog-common@2.3.2
  - @checkstack/common@0.14.1
  - @checkstack/frontend-api@0.7.2
  - @checkstack/integration-common@0.7.2
  - @checkstack/signal-frontend@0.2.2
  - @checkstack/template-engine@0.4.2

## 0.4.2

### Patch Changes

- Updated dependencies [1fee9da]
  - @checkstack/common@0.14.1
  - @checkstack/auth-common@0.8.2
  - @checkstack/automation-common@0.4.2
  - @checkstack/catalog-common@2.3.2
  - @checkstack/frontend-api@0.7.2
  - @checkstack/gitops-frontend@0.5.2
  - @checkstack/integration-common@0.7.2
  - @checkstack/script-packages-frontend@0.3.2
  - @checkstack/secrets-frontend@0.2.2
  - @checkstack/template-engine@0.4.2
  - @checkstack/ui@1.13.2
  - @checkstack/signal-frontend@0.2.2

## 0.4.1

### Patch Changes

- Updated dependencies [13373ce]
  - @checkstack/common@0.14.0
  - @checkstack/auth-common@0.8.1
  - @checkstack/automation-common@0.4.1
  - @checkstack/catalog-common@2.3.1
  - @checkstack/frontend-api@0.7.1
  - @checkstack/gitops-frontend@0.5.1
  - @checkstack/integration-common@0.7.1
  - @checkstack/script-packages-frontend@0.3.1
  - @checkstack/secrets-frontend@0.2.1
  - @checkstack/template-engine@0.4.1
  - @checkstack/ui@1.13.1
  - @checkstack/signal-frontend@0.2.1

## 0.4.0

### Minor Changes

- 9dcc848: Plugin-owned AI tools: every domain plugin contributes its own AI tools (chat assistant + automation AI action), and `ai-backend` is platform-only.

  Every plugin-specific AI tool is owned by the plugin whose domain it acts on, registered via that plugin's own `aiToolExtensionPoint` / `aiToolProjectionExtensionPoint` from its init - the same path an external plugin author uses. `ai-backend` no longer imports or depends on any capability plugin's `*-common`; the dependency direction is strictly plugin -> ai-platform. Pure helpers (`computeFieldDiff`, capability-summary, `ScriptContextKind`) live in `@checkstack/ai-common`.

  Tools shipped:

  - Health checks and automations: full CRUD - `healthcheck.propose` / `automation.propose` and `*.update` (`mutate`, deep-validated) and `*.delete` (`destructive`, always confirm-gated). `healthcheck.propose`'s dry-run calls the new deep `validateConfiguration` so propose-time validation matches apply-time. Assertions are validated against the collector's result schema and the canonical operator vocabulary. Capability-catalog tools (`ai.listCapabilities`, `ai.getCapabilitySchema`), script context tools (`ai.getScriptContext`, `ai.testScript`), and notify-subscriber tools (`healthcheck.notifySystemSubscribers` / `...GroupSubscribers`).
  - Catalog: `catalog.createSystem` / `updateSystem` / `createGroup` / `updateGroup` (`mutate`), `catalog.deleteSystem` / `deleteGroup` (`destructive`), membership tools (`mutate`), plus `catalog.listSystems` / `listGroups` read projections.
  - Incident: `incident.create` / `update` / `addUpdate` / `resolve` / `addLink` (`mutate`), `incident.delete` / `removeLink` (`destructive`), and `incident.get` / `incident.list` read projections.
  - Maintenance: `maintenance.create` / `update` / `addUpdate` / `close` / `addLink` (`mutate`), `maintenance.delete` / `removeLink` (`destructive`), and `maintenance.list` / `get` read projections.
  - Read projections for SLO (`slo.listObjectives`), dependency (`dependency.list`), incident (`incident.list`), healthcheck (`healthcheck.status`), and anomaly (`anomaly.explain`), each gated by the source procedure's own access rule and routed as the principal.
  - Documentation grounding: `ai.searchDocs` / `ai.getDoc` over a build-time bundled docs index (BM25-ish ranking), so the assistant grounds how-to answers in Checkstack's own docs offline.
  - URL introspection: `ai.probeUrl`, an SSRF-guarded read tool the assistant uses to inspect a real endpoint before drafting a health check. Update tools compute a before -> after field diff rendered on the confirm card (approve mode) or an "Applied" card (auto mode), so a change is never silent.

  `ai_analyze` automation action (automation-backend, with an editor connection picker + audited tool calls): runs a bounded AI agent on the run context as the automation's `runAs` service account, so it can never exceed that identity's permissions; destructive tools are never offered; mutating tools auto-apply through the service account's client. Produces an `automation.analysis` artifact downstream actions can branch on. The agent loop is exposed as a headless `aiAgentRunnerRef` service so automation-backend can drive it without depending on ai-backend.

  `notification.notifyForSubscription` is now callable by user / application principals holding `notification.send` (previously service-only). Every tool routes through the user-scoped client, so handler-side authorization is enforced exactly as a direct UI/RPC action; the resolver gate plus the propose/apply re-check at propose AND apply are the additional authority. A systemic authz regression test asserts every registered tool falls into exactly one safe authorization category.

  A new `ai_transport` enum value `automation` records the AI action's tool calls in the `ai_tool_calls` audit log. No new durable state beyond that; each tool is a thin, deterministic wrapper over an existing RPC, so every pod behaves identically.

  This is a beta minor.

- 9dcc848: Automations now run as a configured service account, removing implicit god-mode from the dispatch path.

  BREAKING: every automation must declare a `runAs` application (service account). Previously every automation action ran as the trusted service client, bypassing all access-rule, per-resource, and team-scope checks - so an automation could touch any team's data. Now each automation runs as a bounded `application` principal, and every data-access call an action makes is authorized exactly as that identity. An automation with no `runAs` fails to run with a clear error rather than falling back to the trusted client; legacy automations must be assigned a service account before they run again.

  What changed:

  - New top-level field `runAs` on automations (a `run_as_application_id` column + create/update inputs; `AutomationSchema.runAs`). Required on create; GitOps sets it via the `run-as` metadata label.
  - A new `coreServices.rpcClientAs(applicationId)` mints a short-lived, backend-signed app-principal token; the auth service resolves it LIVE to an `application` principal (reusing `enrichApplicationPrincipal`), so it flows through full `autoAuthMiddleware` enforcement. The dispatch engine threads this client into every action's `execute` as the required `context.rpcClient`.
  - Bind authority (anti-escalation): a user may only bind an application whose access rules are a subset of their own (`isApplicationBindable`); `getBindableApplications` lists only bindable apps, and the create/update handlers enforce the check.
  - `notification.sendTransactional` moves from service-only to access-gated (`notification.send`, a new access rule), so an automation's `runAs` can call the built-in `notify_user` / `notification.send` actions; trusted services still bypass via short-circuit.
  - A "Run as (Service Account)" picker in the automation editor, populated from `getBindableApplications` (server-side filtered to bindable apps), seeding from the loaded `runAs` on edit and passing it into create + update. First-class teaching UX: an inline info banner, a blocked Save with an inline hint until one is chosen, and an empty state linking to the Applications admin + docs when none are bindable.

  State and scale: `runAs` resolution is a pure read over shared tables; the app-principal token is self-contained and verified statelessly, so the per-run client is correct under horizontal scale.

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

- 9dcc848: Add the auto-generated, version-pinned `@checkstack/sdk` package + codegen, and serve its types live to the in-app editor.

  - A new committed workspace package `@checkstack/sdk`, generated from the platform's source of truth by `scripts/generate-sdk.ts` (`generate:sdk` / `generate:sdk:check`): a fully-typed oRPC client (`createCheckstackClient`) over the REST surface with one `InferClient` per plugin contract, real script-authoring helpers (`@checkstack/sdk/healthcheck`, `@checkstack/sdk/integration`) whose runtime body is the same identity function the in-app runner injects, per-subpath `.d.ts` under the package `exports` map, and an editor-only ambient bundle. A `generate:sdk:check` CI guard fails when the committed SDK files drift from a fresh generation. The `@checkstack/sdk` version is stamped from `@checkstack/release` and MUST NOT appear in a changeset (a guard enforces this); the `@checkstack/release` bump here advances the release version so the generated SDK can be published later. The generated client also normalizes its base URL without a backtracking-prone regex, closing a CodeQL `js/polynomial-redos` finding.
  - Live editor type injection: a new version-keyed route `GET /api/script-packages/sdk-types/:releaseVersion` (raw handler in `@checkstack/script-packages-backend`) serves the generated SDK editor bundle with `Cache-Control: private, max-age=1y, immutable`; the pure path-build/parse module lives in `@checkstack/script-packages-common`, shared by backend and frontend. A mismatched version returns `409` so the editor refetches and never serves stale types after an upgrade. The frontend `useSdkTypeInjection` hook fetches the bundle once per session and mounts it into Monaco via `addExtraLib`. Schema-narrowed `context.config` / `context.event.payload` editor types stay local; the package-resolving module declarations come from the one published `@checkstack/sdk` source.

  BREAKING CHANGES: the script-authoring import surface moves from the bare `@checkstack/healthcheck` / `@checkstack/integration` virtual modules to the `@checkstack/sdk/healthcheck` / `@checkstack/sdk/integration` subpaths of the published `@checkstack/sdk` package. The old bare-name imports no longer resolve (an old import now errors in the editor, surfacing the migration). Existing scripts must update the module specifier:

      - import { defineHealthCheck } from "@checkstack/healthcheck";
      + import { defineHealthCheck } from "@checkstack/sdk/healthcheck";

      - import { defineIntegration } from "@checkstack/integration";
      + import { defineIntegration } from "@checkstack/sdk/integration";

  The helper names and their runtime behaviour are unchanged - only the module specifier moves. The global (no-import) helper form continues to work unchanged.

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

- 9dcc848: Move primary navigation into a left sidebar, and serve the user guide in-app.

  Feature navigation (a ~20-item user-menu dropdown) now lives in a persistent left sidebar (a slide-over drawer on mobile), grouped by section with the active route highlighted; the user menu keeps only account actions. A route opts into the sidebar with new `nav` metadata (`{ group, icon, label?, order?, accessRule? }`) on its registration, co-located with path + access + title. The sidebar filters entries with the same access check as page guards. `@checkstack/common` gains `isAccessRuleSatisfied` and a centralized set of in-app doc slugs (`APP_DOC_SLUGS` + `docsPath`, with a test asserting each resolves to a real docs page); `@checkstack/auth-frontend` exports `useAccessRules`.

  The backend now serves the Astro Starlight docs build same-origin at `/checkstack/*` (the same artifact deployed to GitHub Pages), so the user guide is available inside the app including for self-hosted / air-gapped installs (served verbatim, no rebuild, no link rewriting; from `CHECKSTACK_DOCS_DIST`, before the SPA catch-all, degrading gracefully when absent; the Docker image builds and ships `docs/dist`; Vite proxies `/checkstack` in dev). The "Docs" link is a shell-owned external sidebar entry under the Documentation group (book icon), opening `/checkstack/user-guide/` in a new tab; the group renders even when no plugin route contributes to it.

  BREAKING (plugin authors): `UserMenuItemsSlot` is no longer the way to add navigation - registering a top user-menu item no longer surfaces it anywhere. Add `nav` to the page's route instead. `UserMenuItemsBottomSlot` (account items) is unchanged. All bundled plugins have been migrated.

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
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
- Updated dependencies [9dcc848]
  - @checkstack/ui@1.13.0
  - @checkstack/auth-common@0.8.0
  - @checkstack/automation-common@0.4.0
  - @checkstack/catalog-common@2.3.0
  - @checkstack/common@0.13.0
  - @checkstack/template-engine@0.4.0
  - @checkstack/frontend-api@0.7.0
  - @checkstack/gitops-frontend@0.5.0
  - @checkstack/script-packages-frontend@0.3.0
  - @checkstack/secrets-frontend@0.2.0
  - @checkstack/integration-common@0.7.0
  - @checkstack/signal-frontend@0.2.0

## 0.3.0

### Minor Changes

- b995afb: Redesign the automation visual editor to a Home-Assistant-style collapsed-card UX.

  Every item in all three sections (actions, triggers, conditions) now renders as a compact summary row by default - icon, title, and a one-line summary derived from its config. Clicking the row opens the item's full configuration in a right-side sheet that edits the same live definition (no draft/commit step), so closing the sheet keeps the changes. The saved `definition` is unchanged - only the editor presentation - so the visual and YAML views still round-trip losslessly.

  - `@checkstack/ui` `ActionCard` gains three optional, backward-compatible props: `onOpenSheet` (turns the card into a non-expanding summary row that opens a host-supplied sheet on header click), `summary` (the compact one-line hint shown under the title), and `actions` (a typed `ActionCardMenuItem[]` rendered as a three-dot overflow menu). The new `ActionCardMenuItem` type is exported. Existing inline-expand usages are unaffected when the new props are omitted.
  - Per-card commands move into the overflow menu: Disable/Enable, a new Duplicate, and Delete. The drag grip stays on the action card header; actions keep dnd-kit reordering and the parallel id array. Triggers and conditions remain non-reorderable.
  - Duplicate clones an item with fresh, unique ids (via the existing id helpers) and inserts it directly after the original, keeping the editor's parallel id array in sync.
  - Composite actions (choose / parallel / repeat / sequence) keep nesting: a child card inside a parent's sheet opens its OWN sheet, stacking via Radix Dialog's portal + overlay.
  - Cards with validation errors auto-open their sheet and show an error badge on the collapsed row, so problems are never hidden behind a collapsed row plus a closed sheet.

- b995afb: Show auto-generated trigger ids in the automation editor without clicking the field.

  Previously, loading a stored definition (a seeded default, a GitOps-managed automation, or hand-written YAML) whose triggers carried no `id` left the Id field blank until the operator focused and blurred it. The editor now materializes the derived id eagerly on load - the same way the starter automation and "Add step" path already do - so the id is shown (and referenceable as `trigger.id`) immediately. The runtime already derived these ids, so saved definitions are unchanged.

  The auto-incident migration also now writes explicit trigger ids (matching `deriveTriggerId(event)`) into the seeded sustained and flapping automations, so newly seeded defaults carry the same id the editor shows.

- 270ef29: Add progressive disclosure and a live system picker to the automation visual editor.

  The saved `definition` is unchanged - only the editor layout - so the visual and YAML views still round-trip losslessly.

  - Triggers: the event picker and trigger config stay prominent; the optional `id`, gating `filter`, and `for:` dwell move into a per-trigger "Advanced" disclosure that auto-opens when a filter or dwell is set.
  - Actions: per-action metadata (`id`, `description`, `continue_on_error`) moves into an "Advanced" disclosure inside the action card so the action's own configuration leads. Enable/disable stays on the card header.
  - Conditions: the kind selector is grouped so the structured kinds (`numeric_state` / `time` / `state`) lead, the logical combinators follow, and the raw-expression escape hatch is de-emphasised under "Advanced" - all kinds stay reachable.
  - The `state` condition's `entity` is now a live system picker backed by the catalog `getSystems` RPC, with a manual-entry fallback so an id not in the catalog (or a `{{ template }}`) still round-trips losslessly.

- b995afb: Add grouping to automations so they are easier to find.

  Each automation now carries an optional single free-text `group` label (HA-style "category"), stored as its own column on the `automations` row alongside `name` / `description` / `status` - it is NOT part of the definition / YAML. The automations list renders one collapsible section per group (sorted alphabetically, with an implicit "Ungrouped" bucket last), and the edit page gains a type-new-or-pick-existing group picker fed by the new `listAutomationGroups` query. `listAutomations` accepts an optional `group` filter.

  Declaratively managed automations express their group via GitOps `metadata.labels.group`; the reconciler threads it onto the row (blank clears it).

  A Drizzle migration adds the nullable `"group"` column and an index. Existing automations default to no group (Ungrouped) and behave exactly as before.

- 270ef29: Add live state in scope plus duration helpers to the automation sensing layer (Wave 2 Phase 14).

  - `@checkstack/template-engine` ships four pure, synchronous duration filters: `minutes` and `hours` (number to milliseconds), `duration_since` (ms elapsed since an ISO timestamp), and `older_than(thresholdMs)` (boolean dwell check). They compute against real time at call time, so "now" is fresh per evaluation. Fail-safe on null/unparseable input.
  - The dispatch engine pre-resolves live health state into scope before any condition or template evaluation (the engine is synchronous, so inline state queries are impossible). State is folded under a `health` namespace - `health.system.*` for the trigger's context system and `health.systems[<id>]` for ids listed in the automation's new `uses_state` field. One batched `getBulkHealthState` query per evaluation, wired at the fresh-run, resume, and trigger-gate sites. Fail-open: a missing client or provider error yields an empty namespace and a warning, never wedging unrelated automations.
  - New `automationFilterExtensionPoint` lets plugins contribute pure template filters without forking the engine's default registry. Name collisions with built-ins are skipped with a warning.
  - The editor variable-scope resolver and autocomplete catalogue now surface the `health.*` namespace and the new duration filters.

  With this phase alone, an operator can build "notify me when a system has been unhealthy for 30 minutes" using an interval trigger plus a single `health.*` condition - no dwell timer required (the precise event-driven path lands in Phase 15).

- 270ef29: Add the `wait_until` action primitive (Wave 2 Phase 17) - suspend a running automation until a condition becomes true, with an optional timeout (HA's `wait_template`).

  - New `wait_until: { condition, timeout_seconds?, continue_on_timeout? }` primitive. `continue_on_timeout` defaults to true (HA semantics). Added to the schema, the action union, and `detectActionKind`. (The wait is fully reactive - see the reactive-dispatch-pipeline changeset; there is no `poll_seconds`.)
  - `condition` accepts any condition shape - a template string or the Phase 16 structured `numeric_state` / `time` / `state` variants.
  - Reactive resume: if the condition is already true it continues inline; otherwise it persists a `kind: "until"` wait lock (carrying the condition + timeout policy in a new `wait_config` jsonb column). The reactive-dispatch-pipeline changeset replaces the original poll-based re-check with a wake-index + a single timeout timer, so the wait is woken by a relevant entity change rather than ticked on an interval. Resumes take the per-run advisory lock so a wake and a sweep can't double-resume.
  - Survives restart: the wait lock is the source of truth, and the stalled sweeper applies the timeout policy as a backstop if the wake/timer signal is lost.
  - Works nested inside `choose` / `parallel` / `repeat` via the existing resume-remainder mechanism.
  - Editor: a `wait_until` action card (frontend) mirroring `wait_for_trigger` - a `ConditionEditor` plus timeout and continue-on-timeout inputs. The structured numeric/time/state ConditionEditor branches land with the rest of the sensing-layer editor work; the card uses the expression-based editor for now.

- 270ef29: Add the sensing-layer editor UX (Wave 2 Phase 19) - the visual widgets for the duration-aware and structured-condition building blocks from Phases 15-18.

  - New `@checkstack/ui` components (each with a Storybook story):
    - `DurationInput` - number + unit (`seconds` / `minutes` / `hours`) picker emitting the single-unit `Duration` object the backend accepts, so it round-trips losslessly through YAML.
    - `TimeOfDayInput` - HH:MM (24h) input emitting the `"HH:mm"` string the `time` condition's `after` / `before` accept. Both are plain inputs (no animations), so no `usePerformance` gating is needed.
  - `DynamicForm`'s `FormField` gains an additive `x-duration` / `format: "duration"` branch that renders `DurationInput` for schema-driven duration configs. (Additive alongside the existing dispatch; reconciles cleanly with the parallel branch's `FormField` edits.)
  - The `ConditionEditor` kind selector gains `numeric_state` / `time` / `state` structured branches: an operator dropdown (above / below / between) + threshold for numeric, `TimeOfDayInput` + weekday toggles + timezone for time, and a status dropdown + optional `DurationInput` dwell for state. The raw-expression escape hatch is kept. Pure `kindOf` / `defaultForKind` helpers are split into a UI-free `condition-kind` module so they unit-test under bun (the UI barrel drags Monaco).
  - The trigger card gains a `for:` dwell toggle + `DurationInput` (Phase 15's schema was already round-tripping in YAML).

  Visual and YAML views stay lossless; structured conditions authored in either are editable in the other.

- 270ef29: Add the GitOps `Automation` entity kind (Wave 2 Phase 21).

  - `automation-backend` registers an `Automation` kind with the GitOps entity-kind registry (`specSchema: AutomationDefinitionSchema`). Reconcile upserts by name (identity tracked via the returned entity id + provenance); reconciled rows are tagged `managed_by = "gitops"`. Delete is guarded to GitOps-managed rows. An automation's full definition - triggers (with `for:` dwells), structured conditions, the action catalog, mode, `concurrency_scope`, `uses_state`, `state_window_minutes` - can now be declared in Git.
  - `automation-frontend`: the editor reads the GitOps provenance lock (`useProvenanceLock({ kind: "Automation", entityId })`) and, when locked, disables Save / Run-now / Delete and the form fields and shows a `GitOpsLockBanner`.
  - Documented the `Automation` YAML format under the GitOps kinds reference, plus new automation platform overview + plugin-author ("extending") developer-guide pages.

- b995afb: Surface inline-script type errors as automation action badges.

  Every inline `run_script` action in the automation editor is now type-checked
  against its generated `context` types continuously - including actions whose
  cards are collapsed - and any errors show up as the action card's error badge
  (and in the definition issue list), the same surface structural validation
  uses. Previously a type error was only visible as a red squiggle inside the
  open Monaco editor, so a broken script behind a collapsed card (or one
  invalidated by adding a new trigger) went unnoticed until runtime, where the
  bad property access silently read `undefined`.

  Validation runs entirely in the browser via the same standalone TypeScript
  worker the editor uses (new `validateTypeScriptSources` export on
  `@checkstack/ui`), so there is no backend round-trip. Each script is checked by
  prepending its generated `context.d.ts` to the source, which keeps the
  `context` global scoped to that one off-screen file and avoids colliding with
  any open editor. When an automation already contains scripts, a hidden editor
  boots the shared editor services on open so validation runs immediately rather
  than only after the first script card is expanded.

  This covers the automation currently open in the editor. Scripts in other
  automations, or definitions authored via YAML/API, are not type-checked here -
  that platform-wide coverage remains future work for a backend typecheck.

  Also: action cards no longer auto-open their detail sheet when they have
  validation issues; issues now surface only as the card badge, so multiple
  flagged actions no longer pop several sheets open at once.

- b995afb: Improve the automation Run Script secret → env mapping editor and script IntelliSense.

  - **Searchable secret picker with existence validation.** The secret → env mapping editor (`SecretEnvEditor`) now uses a searchable, keyboard-navigable combobox (modeled on `VariablePicker` / `PackageNameCombobox`, `isLowPower`-aware) populated from the secrets plugin's `listSecretNames`, replacing the plain `<input>` + `<datalist>`. A free-typed name still round-trips (a secret may be created later). When a row references a name that the loaded list does not contain, the row shows a non-blocking warning (red border + message); save is not prevented. The existence check lives in a pure, unit-tested `unknownSecretNames` helper.
  - **Clearer field description.** The `secretEnv` field descriptions on the `run_script` / `run_shell` actions no longer show the stored `${{ secrets.NAME }}` template (which is confusing in a UI that takes a bare name); they now describe the actual UI behavior and how the value is injected (`process.env.<ENV_NAME>` / `$<ENV_NAME>`) and masked.
  - **`process.env.<ENV_NAME>` autocomplete.** Declared `secretEnv` env-var names now autocomplete under `process.env.` in the Run Script (TypeScript) Monaco editor and are typed `string`, via an ambient `NodeJS.ProcessEnv` augmentation merged into the editor type definitions. New pure, unit-tested generators `generateSecretEnvTypes` and `secretEnvEnvNames` (exported from `@checkstack/automation-frontend`) drive this; the augmentation coexists with `@types/node`'s existing index signature.
  - **Shared combobox-interaction helper.** The "opens-then-immediately-closes" popover guard (`comboboxAnchorProps` / `isAnchorInteraction`) is promoted from `@checkstack/script-packages-frontend` into `@checkstack/ui` so the new secret picker and the existing package/version comboboxes share one implementation; the package comboboxes now import it from `@checkstack/ui` and the local copy is removed.

- b995afb: Add type-picker modals for the automation editor's Triggers and Conditions sections, matching the Actions "Add step" picker.

  Instead of immediately creating a default element, both sections now open a searchable, grouped picker dialog so the operator chooses the type up front. The "Add" button moves out of each card's header to a bottom button styled exactly like the Actions "+ Add step" button.

  - Triggers: a new "Add trigger" picker over the registry's trigger events (grouped by category, searchable). On pick the trigger is created with a unique default id (deduped against siblings) and appended.
  - Conditions: a new "Add condition" picker over the condition kinds (grouped Structured / Logical / Advanced, searchable). On pick a schema-seeded default for that kind is appended.
  - The shared `PickerRow`, add button and search input are extracted into a reusable `picker-dialog` module; `AddActionDialog` now consumes them.
  - Condition kinds gain a `CONDITION_KIND_META` registry (label, description, icon, group) as the single source of metadata for the picker.
  - Since the type is now chosen up front, the redundant in-sheet selectors are removed: the trigger config sheet drops its editable "Event" dropdown (keeping a read-only owner/description context line), and the top-level condition sheet drops its kind selector (swap kind = delete + re-add). Nested combinator clauses and the action `condition`-guard body keep their inline kind selector.
  - New automations now start empty (no pre-filled trigger or action); the empty-state hints guide the operator to add a trigger and steps via the pickers.

  The saved `definition` is unchanged - only how items are added - so the visual and YAML views still round-trip losslessly. Triggers and conditions remain non-reorderable.

- b995afb: Add the entity state machine core (`defineEntity`) - the foundational primitive of the reactive automation engine - as a Model-B plugin-backed reactive WRAPPER with NO framework-owned current-state storage.

  `defineEntity` owns NO current-state storage of its own. Each kind declares a required plugin `read` accessor pointing at wherever its state lives (its own durable table, or a value computed on read from its own durable tables), and `defineEntity` makes that state reactive. There is no framework current-state store and no "homeless" fallback: every kind is plugin-backed. This makes a non-reactive write structurally impossible and guarantees every transition is durably logged without duplicating the plugin's state.

  - `@checkstack/automation-backend`:

    - New `automation.entity` extension point exposing `defineEntity(input)`, `declareNonReactiveState(input)`, `onEntityChanged(...)`, and `registerChangeDeriver(...)`. automation-backend registers the impl in `register`, so other plugins can resolve it and declare entities during their own `register`/`init` (Proxy-buffered until the impl registers).
    - **Driven single mutation entry point.** All reactive-state writes go through `handle.mutate({ id, opts?, apply: () => Promise<TState> })`. The handle snapshots `prev` via `read` BEFORE the write, runs the plugin's `apply` (the actual write, committed in the PLUGIN's own transaction, returning the resulting state), validates `next` (zod), masks run-originated writes through the run-secret registry, diffs prev to next, and on a real diff appends the field-level transition rows to `entity_transitions` and emits `ENTITY_CHANGED` - both AFTER the plugin write commits (never on a rolled-back / throwing write). A structurally-unchanged write is a no-op. `handle.remove({ id, opts?, apply: () => Promise<void> })` is the tombstone counterpart (records the tombstone transition, emits next = null).
    - **Cross-plugin transaction boundary.** `apply` takes NO framework tx: a plugin-backed kind lives behind a DIFFERENT drizzle client than `entity_transitions`, and two clients cannot share one transaction. The plugin write is authoritative; the transition-log append runs in the framework's own transaction AFTER the plugin write commits. A failure between them leaves correct plugin state with a missing history row (a gap, never a corruption).
    - **`get` / `getMany`** route to the kind's `read`; **`inStateSince` / `inStateForMs` / `transitionCount`** read the per-field `entity_transitions` log (generalizing Phase-13 health transitions to any entity).
    - **No framework keyed store.** There is no generic `entity_state` table, no `createKeyedStore`, and no `entityKeyedStoreServiceRef`: kinds whose state has no domain table of their own (the `health` aggregate, the `slo` budget/streak view) compute their `read` on demand from their own durable data instead of materializing a framework copy. `entity_transitions` (the change-history log) is the framework's ONLY persistent table and is written for EVERY kind regardless of where current state lives.
    - **`entityResolverFor(kind)`** routes scope enrichment + the reactive `wait_until` wake re-eval to each kind's `read` accessor. Generalized scope enrichment (`enrichScopeWithEntities`) folds any `state.<kind>.<id>` ref into `scope.state.<kind>.<id>.<field>`. The rich `scope.health.*` condition snapshot (status, latency, success rate, in-maintenance, transitions-in-window, ...) is resolved EXCLUSIVELY through the healthcheck RPC path (the health aggregate is computed on read, not stored as a framework row) and the generic entity pass never writes `scope.health`; `state.health.*` remains the minimal reactive entity view. These are two complementary projections by design, not a migration shim.
    - **Horizontal-scale read-consistency guard.** A reactive entity's current state MUST be globally readable from shared/durable storage, never process-local memory (`.agent/rules/state-and-scale.md`). Enforced by the `checkstack/no-pod-local-entity-state` ESLint tripwire at the `defineEntity({ read })` boundary (wired at `warn`) and the deterministic `cross-pod-read-consistency.it.test.ts` integration test.
    - Load-time validation hard-fails a malformed registration (non-`z.object` state, missing/duplicate `kind`, or a missing / non-function `read`).
    - The `ENTITY_CHANGED` hook is internal (not exported); the change emitter buffers events produced during the init window and flushes them in order once the hook wiring is available in `afterPluginsReady`.

  - `@checkstack/automation-common`:

    - New `EntityChangedSchema` (the `ENTITY_CHANGED` payload - `kind`, `id`, `prev`, `next`, `delta`, `changedFields`, `actor`, `occurredAt`) and `DispatchJobSchema` (the Stage-2 `trigger` / `wake` dispatch job).

  - `@checkstack/automation-frontend`: the `wait_until` editor no longer offers the inert `poll_seconds` field (reactive waits don't poll).

  This phase adds the primitive only: domains are migrated in their own changesets. No external behavior changes for existing automations.

  BREAKING CHANGES: There is no framework current-state store. Any out-of-tree plugin must own its entity state in its own durable storage (its own table, or a compute-on-read over it) and pass a `read` accessor to `defineEntity`. `createKeyedStore` / `KeyedStore` / `entityKeyedStoreServiceRef` / `EntityKeyedStoreService` do not exist, and there is no `entity_state` table. `handle.set` / `handle.patch` and the `indexes` option do not exist; all writes go through `handle.mutate` / `handle.remove`.

- b995afb: Fix `context.*` IntelliSense disappearing in the automation inline-script editor.

  The action editor concatenates the scope-derived `declare const context`
  global with the `secretEnv` `process.env` augmentation into a single Monaco
  extra-lib. `generateSecretEnvTypes` emitted module-form output
  (`declare global { … } export {};`), and the top-level `export {};` turned the
  whole concatenated `.d.ts` into a module - which silently demoted
  `declare const context` from a global ambient to a module-local binding, so
  `context.trigger.payload` (and everything under `context`) stopped
  autocompleting. Because the empty case also emitted `export {};`, every
  automation script action was affected regardless of declared secrets. Health
  check script editors were unaffected (they never merge the secretEnv lib).

  `generateSecretEnvTypes` now emits a global-script-compatible ambient
  augmentation (`declare namespace NodeJS { interface ProcessEnv { … } }`) and an
  empty string when there is nothing to declare, so the merged extra-lib stays a
  global script and `context` remains globally visible. A regression test guards
  that the merged `context + secretEnv` output contains no top-level
  `export`/`import`.

- 270ef29: Add in-UI script testing for automation `run_script` / `run_shell` actions.

  A new `testScript` RPC runs a TypeScript or shell script against an
  editable, auto-seeded sample context using the same sandboxed runner the
  real action uses, so operators can test scripts directly in the editor
  without dispatching a whole automation. Surfaces beneath any script field
  flagged `x-script-testable` via the new `ScriptTestPanel` /
  `ContextSampleEditor` components in `@checkstack/ui` and the
  `scriptTestRenderer` prop threaded through `DynamicForm`.

  - `@checkstack/automation-common`: adds the `testScript` contract +
    `ScriptTest*` schemas (gated by `automation.manage`).
  - `@checkstack/automation-backend`: implements `testScript` reusing the
    shared ESM / shell runners; central-only, time-bounded.
  - `@checkstack/backend-api`: new `x-script-testable` config-schema
    metadata propagated to the frontend JSON Schema.
  - `@checkstack/ui`: new `ScriptTestPanel` + `ContextSampleEditor`
    components and a `scriptTestRenderer` prop on `DynamicForm`.
  - `@checkstack/automation-frontend`: wires the test panel into the action
    editor.
  - `@checkstack/integration-script-backend`: marks the `run_script` /
    `run_shell` script fields as testable.

- 270ef29: Extend in-UI script testing to health-check collectors, and add
  load-from-run replay for automation script tests.

  - Health-check collectors: a new `testCollectorScript` RPC runs the
    inline-script (TypeScript) collector and the shell `script` collector
    against an editable, auto-seeded sample context using the same
    sandboxed runner the real collector uses. Surfaces beneath the
    collector script fields in the collector editor (both marked
    `x-script-testable`). Gated by `healthcheck.configuration.manage`.
  - Automation replay: a new `getRunScopeForReplay` RPC reconstructs an
    editable test context from a real run (trigger + persisted artifacts,
    plus the durable scope snapshot when the run is still in-flight), and
    the script-test panel gains a "Load from run" picker that seeds the
    sample context from a past run.

  Note: health-check executions do not persist the script / config /
  check / system that produced a result, so there is no health-check
  replay - auto-seed is the only context source for collector tests. This
  is by design; see the feature plan.

- b995afb: Autocomplete the import specifier itself in script editors.

  Lazy type acquisition only loads a package's types once its name is already in the buffer, so while you were still typing the import specifier (`import {} from "lod"`) there were no suggestions - the lazy-ATA catch-22. Script editors now suggest installed package names directly in import-specifier position; selecting one (e.g. `lodash`) inserts the name, and the existing ATA loop then loads its `@types/lodash` closure so members complete.

  - `@checkstack/ui`: `CodeEditor`/`TypefoxEditor` gained an injected `importablePackages?: string[]` prop and a dedicated Monaco completion provider (registered once per `typescript`/`javascript` language, scoped to the editor's model, disposed on unmount). It fires ONLY when the cursor is inside an import/require module-specifier string - detected by a new pure, unit-tested helper `importSpecifierCompletionContext(lineUpToCursor)` that handles `from "…"`, bare `import "…"`, `require("…")`, and dynamic `import("…")`, returns the partial specifier + the replace range, and returns null once the string is closed or outside an import. Items are `kind: Module`, insert the bare name without touching the quotes, and coexist with (do not replace) the TS worker's own completions. Trigger characters: `"`, `'`, and `/` (for scoped subpaths); manual invoke (Ctrl+Space) also works. A new pure helper `importablePackageNames` filters a raw manifest name list (excludes `@types/*`, dedupes, sorts).
  - `@checkstack/script-packages-frontend`: `useScriptPackageTypeAcquisition()` now also returns `importablePackages`, derived from the installed manifest (what is actually resolvable at runtime) with `@types/*` companions excluded - you import `lodash`, never `@types/lodash` (the `@types` package still backs the closure types).
  - `@checkstack/automation-frontend` / `@checkstack/healthcheck-frontend`: pass `importablePackages` into `DynamicForm` alongside the existing `acquireTypes` wiring, so both the Run Script action editor and healthcheck collector editors get import-name completion.

  The completion list is plugin-agnostic in `@checkstack/ui` (the names are injected); it never fires outside import-string positions, so normal completions are unaffected.

- b995afb: Fix package IntelliSense in script editors: lazy Automatic Type Acquisition (ATA) with proper `@types/*` resolution.

  Script editors (automation "Run Script (TypeScript)" and healthcheck collectors) now provide real autocomplete for installed npm packages. Importing a package whose types live in DefinitelyTyped - e.g. `import { debounce } from "lodash"` (lodash ships no own types; `@types/lodash` does) - now yields member completions. Previously no package completions appeared at all.

  Root cause: the old rollup wrapped each package's raw, multi-file `.d.ts` (with `export =`, `export as namespace`, and triple-slash `/// <reference path>` chains) inside a single `declare module "<name>" { ... }`, which the TypeScript worker silently rejected, and it truncated large type sets (lodash is ~866 KB across ~700 files) at a 256 KB cap.

  The fix registers the REAL declaration files at their `node_modules/...` virtual paths and lets TypeScript's own NodeJs + `@types` resolution do the work:

  - `@checkstack/script-packages-backend`: replaced `rollupPackageTypes` with a tree-driven closure extractor (`resolvePackageTypeClosure`). Given a bare specifier, it resolves against the materialized tree - own types via `package.json` `types`/`typings`/`exports` (bundled-types packages like `zod`/`dayjs`), the `@types/<mangled>` companion when it exists (`lodash` -> `@types/lodash`, scoped `@babel/core` -> `@types/babel__core`), or both, or neither (graceful empty, never a throw). It follows `/// <reference path|types>` and relative imports, includes each package's `package.json`, leaves every file UNWRAPPED, and surfaces a `truncated` flag instead of silently capping. Served from a new raw, HTTP-cacheable route `GET /api/script-packages/types/:lockfileHash/:specifier` (`Cache-Control: private, max-age=1y, immutable`), auth-gated by `script-packages.read`.
  - `@checkstack/script-packages-common`: **BREAKING** - replaced the `listPackageTypes` RPC procedure and `PackageTypesSchema { name, version, dts }` with `PackageTypeClosureSchema` (a `{ path, content }` file-map plus `hasOwnTypes`/`hasAtTypes`/`notFound`/`truncated`) served over the cacheable HTTP route. Added a shared `buildTypeAcquisitionPath`/`parseTypeAcquisitionPath` path contract.
  - `@checkstack/ui`: `CodeEditor`/`TypefoxEditor` gained an injected `acquireTypes` resolver + `acquireResetKey`. On debounced buffer change it parses bare `import`/`require` specifiers (pure, unit-tested) and lazily fetches + registers each NEW package's closure via `addExtraLib` at `file:///node_modules/...`, deduped by a shared acquired-set that resets when the install hash changes. Compiler options set `moduleResolution: NodeJs`, `baseUrl: "file:///"`, and `typeRoots` so a bare import resolves to its `@types` companion. The `context` ambient global keeps working unchanged.
  - `@checkstack/script-packages-frontend`: replaced the old `useScriptPackageTypes` (which concatenated the broken `dts`) with `useScriptPackageTypeAcquisition()`, returning the `acquireTypes` resolver (targets the cacheable route, zod-validates the response) and the current `lockfileHash` as `acquireResetKey`.
  - `@checkstack/automation-frontend` / `@checkstack/healthcheck-frontend`: wired the resolver into the Run Script and collector editors.

  State & scale: the type closure is derived on read from the materialized package tree (no new durable state). The editor's acquired-set is pod-local UI bookkeeping; the route is keyed by the cluster-wide `lockfileHash`, so the browser HTTP cache is correct across pods and only refetches after a new install changes the hash.

- 270ef29: Wire up the script-packages RPC router, admin UI, and editor IntelliSense.

  - `script-packages-backend`: the oRPC router implementing the full
    contract (allowlist CRUD, registry config with encrypted write-only auth
    token, `installNow` via the elected installer, size cap, storage backend
    selection, install state, `getManifest` / `downloadBlob` for reconcilers,
    and `listPackageTypes`), the `installNow` controller (election, size-cap
    enforcement, `script-packages.changed` emit, blocked during migration),
    the `.d.ts` rollup, the singleton config stores, and the full plugin
    wiring (broadcast-hook reconcile + startup backstop).
  - `script-packages-common`: admin route for the settings page.
  - `script-packages-frontend`: the Settings -> Script Packages admin page
    (allowlist, install state + size, registry/storage summary, satellite
    sync) and the `useScriptPackageTypes()` hook.
  - `automation-frontend` / `healthcheck-frontend`: merge installed-package
    `.d.ts` into the script-editor `typeDefinitions` so `import` from an
    allowlisted package autocompletes in every script field.

- b995afb: Fix the automation Run Script action's `secretEnv` (secret → env mapping) test wiring and tolerate bare secret names.

  - `@checkstack/ui` `ScriptTestPanel` now accepts the script field's declared `secretEnv` and renders an optional per-secret test-override input. The `ScriptTestRenderer` callback (DynamicForm) receives the SIBLING `x-secret-env` mapping value, located by annotation (not by field name), so a testable script field forwards it to the panel. Previously the test path never sent `secretEnv`, so `buildTestSecretEnv` got `undefined` and `process.env.<env>` was undefined in an in-UI test. Now an override-less test injects `__SECRET_<NAME>__` placeholders, and any operator override is masked from the output. Real secret values are still NEVER resolved in the test path.
  - `@checkstack/automation-frontend` forwards the action's `secretEnv` and the collected overrides to `testScript`.
  - `@checkstack/secrets-common`: the `secretEnv` mapping VALUE now accepts EITHER a `${{ secrets.NAME }}` template OR a bare secret name, normalizing a bare name to the canonical `${{ secrets.NAME }}` template on parse. This is a forgiving / NARROWING input change (more inputs accepted; stored/output form is unchanged and still the template), not a breaking change. Existing data and YAML shorthand like `secretEnv: { secret: SECRET }` now pass config validation instead of failing with "Must contain a ${{ secrets.NAME }} reference". Partial inline interpolation (e.g. `u:${{ secrets.pw }}@host`) keeps working unchanged; values that are neither a secret reference nor a valid secret name are still rejected.
  - `@checkstack/ui` `parseSecretName` tolerates a legacy bare secret name for display so the picker shows the same name for both the template and the bare form.

  The healthcheck collector test panel was checked: its config has no `x-secret-env` field, so it needed no secret wiring (only the `onRun` signature change, which is backward compatible).

- 270ef29: Secrets platform Phase 2: secret -> env-var mapping with central resolve, inject, and mask.

  - Script consumers declare a least-privilege `secretEnv` allowlist
    (`{ ENV_NAME: "${{ secrets.NAME }}" }`). The automation `run_script` /
    `run_shell` actions resolve ONLY the declared secrets via
    `secretResolverRef.resolveForRun`, inject them into the runner env for
    that run (memory-only; the ESM runner gained a per-run `env` option), and
    mask their values out of stdout/stderr/result/error via the run-scoped
    masking context. A missing required secret fails the run clearly. No
    ambient secret access.
  - Test panel: `testScript` / `testCollectorScript` inject named
    `__SECRET_<NAME>__` placeholders by default, or user-supplied per-secret
    overrides; real production values are never resolved in the test path,
    and overrides are masked out of the result.
  - Healthcheck collectors carry the `secretEnv` field for authoring +
    the test panel; runtime injection on satellites lands in Phase 3.
  - Editor UX: a new `@checkstack/ui` `SecretEnvEditor` renders `x-secret-env`
    record fields with `${{ secrets.* }}` name autocomplete (from
    `listSecretNames`), wired into the automation action editor and the
    healthcheck collector editor. New `withConfigMeta` helper +
    `x-secret-env` config-meta key in `@checkstack/backend-api`.

- b995afb: Add an optional `partitionBy` override to the windowed-count trigger gate.

  A trigger's `window` block now accepts `partitionBy`, a bare expression (same flavour as `filter`, no `{{ }}`) that controls the key the occurrence count is bucketed by. When omitted, the gate keys by the trigger's built-in context key exactly as before (per system for health triggers), so existing automations are unchanged. When set, the expression is evaluated against the same trigger scope `filter` uses and coerced to a string - e.g. `trigger.payload.severity` for a per-severity rate, or `trigger.payload.systemId + ":" + trigger.payload.checkId` for a composite key. If the expression evaluates to null/undefined/empty or fails to evaluate, the gate falls back to the built-in context key (never global counting); eval errors are logged, matching the gate's fail-open posture.

  Triggers can now declare `contextKeyLabel` (a UI hint, e.g. `"system"`) describing their built-in context dimension. It is surfaced through `TriggerInfo` so the editor's window "Partition by" field shows the default partition ("Leave blank to count per system" / "per automation" when a trigger has no context key). The healthcheck system triggers (`system_health_changed`, `system_degraded`, `system_healthy`, `check_failed`) and the built-in `numeric_state` trigger set it to `"system"`. This is a pure UI hint with no runtime behaviour.

  The automation editor's window block gains a "Partition by" expression input (reusing the trigger filter's `trigger.payload.*` autocomplete), and the collapsed trigger card summary shows the partition when set.

- b995afb: Add a generic windowed-count / rate trigger gate, and express flapping detection on it.

  Any trigger can now carry a `window: { count, minutes, refire }` block: the automation engine records each qualifying occurrence (after the structured config gate and the operator's `filter`) in a durable append log and counts rows within the trailing sliding window, scoped per context key (e.g. per system). `refire: "every"` (default) fires on every occurrence at/over the threshold; `refire: "once"` fires only on the crossing edge and re-arms as old occurrences age out. The gate runs in `maybeStartRun` after `filter` and before the `for:` dwell, so it composes with both.

  Flapping is now an instance of this mechanism rather than a bespoke detector. The healthcheck `system_health_changed` raw change event plus a `filter` (`trigger.payload.newStatus != "healthy"`) plus `window: { count: 3, minutes: 60, refire: "once" }` reproduces flapping in the engine.

  State-and-scale: window state lives in the new `automation_window_events` Postgres table (FK-cascade on the automation, the same delete-lifecycle as `automation_dwell_timers`). The count is read with pure SQL so every pod computes the same answer; the work-queue claim gives exactly one INSERT per emission, so there is no double-count. Rows older than the 24h schema cap are pruned by the existing stalled-sweeper. The `once` policy is best-effort under at-least-once redelivery (a redelivered emission can skip the exact crossing edge; `every` is redelivery-tolerant).

  **BREAKING CHANGES:**

  - The `healthcheck.flapping_detected` automation trigger and the `healthcheck.flapping_detected` hook are REMOVED. Flapping is now detected by the windowed-count gate on the `healthcheck.system_health_changed` trigger (`window` block, `refire: "once"`).
  - Flapping is now PER-SYSTEM (the aggregated `health` entity), not per-`(system, configuration)`. Subscribe to `check_failed` with a `window` instead if you need per-check rate detection.
  - The healthcheck `health_check_unhealthy_transitions` table is DROPPED (the per-check flapping audit log is no longer kept; counting moved into the engine).
  - The backend-only `automation.subscriptions` service ref (`automationSubscriptionsRef` / `AutomationSubscriptions`) is REMOVED. The engine enumerates subscribers internally and the window gate runs per-automation inside `maybeStartRun`, so the external read-ref is no longer needed.
  - Existing user-created flapping automations are AUTO-MIGRATED on boot: any trigger on `healthcheck.flapping_detected` is rewritten to `healthcheck.system_health_changed` + the canonical unhealthy-transition filter + `window: { count: transitions ?? 3, minutes: windowMinutes ?? 60, refire: "once" }`, dropping the old `config`. A pre-existing trigger filter is replaced with the canonical one (logged per row). An enabled automation that still references the removed event after migration logs a warning.

### Patch Changes

- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [270ef29]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
- Updated dependencies [b995afb]
  - @checkstack/ui@1.12.0
  - @checkstack/automation-common@0.3.0
  - @checkstack/template-engine@0.3.0
  - @checkstack/script-packages-frontend@0.2.0
  - @checkstack/secrets-frontend@0.1.0
  - @checkstack/gitops-frontend@0.4.7

## 0.2.0

### Minor Changes

- e2d6f25: feat(automation): connection picker for integration actions + restore Integrations menu

  Connection-backed automation actions (Jira, Teams, Webex) now render a
  working connection picker plus cascading provider dropdowns in the
  visual editor, and the Integrations entry is back in the user menu.

  **Contract.** `ActionDefinition` gained an optional
  `connectionProviderId` (and it is surfaced on `ActionInfoSchema` and
  mapped in the `listActions` router). It carries the integration
  provider's fully-qualified id, derived from the provider plugin's own
  `pluginMetadata.pluginId` (never a hardcoded string), so the editor
  knows which provider backs an action's dropdowns and it matches the
  `qualifiedId` the integration provider registry assigns.

  **Providers.** Jira, Teams and Webex each export
  `*_PROVIDER_LOCAL_ID` / `*_PROVIDER_QUALIFIED_ID`, register their
  provider with the local id, and add a `CONNECTION_OPTIONS`
  (`"connectionOptions"`) resolver name. Their `post_message` /
  issue actions set `connectionProviderId` and expose `connectionId`
  as an `x-options-resolver` dropdown instead of a hidden field.

  **Frontend bridge.** A new `useConnectionOptionResolvers` hook
  (`@checkstack/automation-frontend`, which now depends on
  `@checkstack/integration-common`) turns an action's
  `x-options-resolver` schema fields into live data: the
  `connectionOptions` resolver lists the provider's connections via
  `listConnections`, and every other resolver name is forwarded to
  `getConnectionOptions` for the selected `connectionId`, passing the
  live form values as `context` for dependent fields. `ProviderActionBody`
  now passes this map to `DynamicForm` (it was previously missing
  entirely, so connection-backed actions had no working dropdowns).

  **frontend-api.** `usePluginClient` procedures now also expose a typed
  imperative `.call(input)` alongside `.useQuery` / `.useMutation`, for
  async callbacks that cannot host a hook (such as a `DynamicForm`
  options resolver). Additive, non-breaking.

  **Integrations menu.** Re-added `IntegrationMenuItem` and a new
  `IntegrationsLandingPage`, wired into `integration-frontend` as a list
  route and a `UserMenuItemsSlot` entry under the "Configuration" group.

  **Action card polish.** The action editor's secondary metadata (id,
  description, failure behaviour) is now grouped into one quiet settings
  panel with consistent small uppercase "eyebrow" labels, so the action's
  own configuration stays the focal point. The raw failure checkbox was
  replaced with the standard `Checkbox` control, and the provider action
  picker / configuration sections gained consistent section headers and a
  divider. The per-step "type" dropdown was removed: an action's kind is
  fixed at creation, so changing it now means adding a new step and
  deleting the old one (avoids the surprising full-config reset that
  switching kinds used to trigger).

  **Add-step picker.** Adding a step now opens a Home-Assistant-style
  dialog where the operator decides the step type up front: an "Actions"
  tab lists the registered provider actions grouped by category
  (searchable; picking one presets the step's `action`), and a "Blocks"
  tab lists the structural building blocks (choose / parallel / repeat /
  etc.). Because the concrete action is chosen here, the in-card action
  switcher was removed - a step's action is fixed once created. Composite
  blocks now start with an empty child list (filled via the nested
  add-step picker) instead of seeding an unconfigurable empty action.

- 41c77f4: feat(automation): deep + live definition validation surfaces invalid values, keys and ids — marked inline

  Previously `validateDefinition` only checked the structural shape via
  `AutomationDefinitionSchema`, where an action's `config` is typed as
  `z.record(z.unknown())`. So a bad config value (e.g. `level:
debugthisiswrong` on `automation.log`) passed validation, and switching
  to the visual editor just showed an empty dropdown with no explanation.

  **Backend — deep validation.** New `collectDefinitionIssues` walker
  validates the whole definition semantically, not just structurally:

  - unknown trigger `event` / action `action` ids,
  - each provider action's `config` against the registered action's own
    schema (wrong enum value, missing required field, wrong type),
  - each trigger's `config` against the trigger's `configSchema`,
  - **unknown / typo'd config keys** — object configs are validated in
    strict mode, so `levle: "info"` is reported rather than silently
    stripped,
  - recurses through `choose` / `parallel` / `repeat` / `sequence` so
    nested action configs are covered too.

  Issues come back with a dot-joinable `path` (e.g.
  `actions.0.config.level`, `triggers.1.event`). The `validateDefinition`
  RPC now returns these.

  **Frontend — live + inline.** The automation editor re-validates on
  every edit (debounced ~400ms) in BOTH tabs, and marks the offending
  content in place rather than in a separate alert panel:

  - **YAML tab** — issues (and YAML syntax errors) are squiggled at the
    exact node. `@checkstack/ui`'s `CodeEditor` gained a `markers` prop;
    the editor maps each issue's `path` onto the YAML document's node
    range via a new `computeYamlMarkers` helper (walking up to the
    nearest existing ancestor when a key is absent, e.g. a missing
    required field).
  - **Visual tab** — the specific card carrying an issue is marked: a
    destructive border + warning icon + the field-level messages. A
    `ValidationProvider` context partitions issues by owner (action card
    / trigger card / condition / top-level) using the action-node path
    grammar, so a nested action's config error attaches to the nested
    card, and a `choose`'s own `when` error attaches to the choose card.
    `ActionCard` gained an `errors` prop. So importing YAML with a bad
    value (the empty-dropdown case) now visibly flags the card instead of
    being silent.

  The big error alert is gone; the only residual panel is a slim fallback
  for the rare top-level issue that can't attach to any card.

  Note: strict config validation means an action whose config schema
  intentionally allowed extra keys would now flag them; action configs
  across the platform declare all their fields, so this only catches
  genuine typos.

- 41c77f4: fix(automation): editor UI fixes — action-config autocomplete, popup edge clamping + scroll, de-misleading action icon

  Four fixes to the automation editor's visual mode:

  - **Template autocomplete on action config fields.** A provider
    action's config form (e.g. `automation.log`'s `message`) rendered
    plain string fields with no `{{ … }}` autocomplete — only the
    condition/expression fields had it. `DynamicForm` gains a
    `templateCompletionProvider` prop; when supplied, default single-line
    string fields render a `TemplateValueInput` wired to it instead of a
    bare `Input`. The automation editor passes the staged template-mode
    provider, so config fields now get the same field / comparator / value
    / filter completion as conditions. Other `DynamicForm` consumers are
    unaffected (the prop is opt-in; without it string fields stay plain).

  - **Autocomplete popup no longer overflows the window.** The popup is
    now edge-aware: it flips above the input when there isn't room below,
    anchors to the input's right edge when a left-anchored popup would
    spill past the right edge, and caps its height to the available space
    (the list scrolls within it). The placement decision is extracted into
    a pure, unit-tested `computePopupPlacement` helper.

  - **Keyboard navigation scrolls the popup.** Arrowing through a list
    taller than the popup now scrolls the highlighted row into view
    (`scrollIntoView({ block: "nearest" })`) instead of leaving the
    selection off-screen.

  - **Action card icon no longer looks like a run button.** The "action"
    kind used a `Play` triangle, which reads as a test/run control but
    actually sits inside the card's expand toggle (so clicking it just
    collapsed the card). Swapped to `Zap`, the conventional
    automation-action glyph, which carries no "click to run" affordance.

  - **Inline-script actions get their typed runtime context.** The Monaco
    editor for `Run Script (TypeScript)` was falling back to an untyped
    default context because the editor never received type definitions.
    `useVariableScope` now also returns the `declare const context: …`
    declarations from `generateAutomationContextTypes` (already built, but
    never wired), and the provider action body forwards them to
    `DynamicForm` so `context.trigger.payload` is typed as the discriminated
    union over the automation's subscribed triggers, with
    `context.artifacts` / `context.var` / `context.repeat` in scope at the
    action's position. Shell scripts get their context the same way every
    other config string does: `{{ … }}` templates are expanded by the
    dispatch engine (`renderValue`) before the script runs, with the same
    field autocomplete as other template fields.

- e1a2077: feat(automation): reference artifacts by explicit action id (`artifacts.<id>.<name>`)

  Multiple actions of the same type (e.g. two "create Jira issue" steps) used
  to collide: both produced the artifact type `integration-jira.issue`, so a
  template could only ever reach "the most recent one of that type". Artifacts
  are now addressed by the producing action's instance `id` instead.

  - Templates reference a produced artifact solely as
    `{{ artifacts.<actionId>.<localArtifactName>.<field> }}`, e.g.
    `{{ artifacts.open_jira.issue.issueKey }}`. The local artifact name is the
    producing action's `produces` id with the owning plugin prefix stripped
    (`integration-jira.issue` -> `issue`).
  - `@checkstack/automation-backend`: the dispatch engine nests each produced
    artifact under `artifacts[actionId][localName]` in the template scope and
    records the `actionId` on the artifact row. `validate-definition` now
    enforces that action ids are unique within an automation and that every
    artifact-producing action carries an id.
  - `@checkstack/automation-common`: action `id` is constrained to an
    identifier (`/^[a-zA-Z_][a-zA-Z0-9_]*$/`) so it is always usable as a
    plain template segment. The variable-scope resolver surfaces
    `artifacts.<id>.<name>` (with full field completion) in the editor.
  - `@checkstack/automation-frontend`: the action editor now has editable `Id`
    and `Description` inputs (previously settable only via the YAML view), and
    new steps get an auto-assigned, unique, log-friendly default id that the
    operator can rename. Action ids are recorded on every run step, so run
    logs are parseable by id regardless of kind.

  **BREAKING (beta):** the previous flat, type-keyed scope form
  `{{ artifacts["integration-jira.issue"] }}` is removed. Reference artifacts
  by the producing action's id instead. Action ids may no longer contain
  hyphens or dots (identifier characters only). Artifacts are per-run and
  ephemeral, so no stored-data migration is needed.

- 41c77f4: feat(automation): native per-editor context for script actions (typed `context` for TS, `$ENV` for shell)

  Script action editors had a confusing dual system: the TypeScript editor
  type-checked `{{ }}` template text as code (so `{{ artifact.x }}` errored
  with "Cannot find name"), and the runtime never actually populated the
  `context` object. This standardises on a single, native context-access
  mechanism per editor kind.

  **Run scope reaches actions.** `ActionExecutionContext` gains a `scope`
  (`{ trigger, artifacts, vars, repeat? }`), populated by the dispatch
  engine from the same scope it already uses for `{{ }}` rendering. Actions
  that need broad context (the script actions) read from it instead of
  having to declare every artifact type in `consumes`. Additive and
  optional, so existing actions are unaffected.

  **TypeScript / JavaScript → typed `context`.** `run_script` now builds
  `context` from the run scope, so `context.trigger.payload`,
  `context.artifacts`, `context.var`, `context.repeat`, and
  `context.automation` are populated at run time (previously
  `context.trigger` was always empty). The editor types match via
  `generateAutomationContextTypes`.

  **Shell → `$CHECKSTACK_*` env vars.** `run_shell` flattens the run scope
  into environment variables (e.g. `$CHECKSTACK_TRIGGER_PAYLOAD_TITLE`,
  `$CHECKSTACK_ARTIFACT_INTEGRATION_JIRA_ISSUE_ISSUEKEY`). Arrays become a
  single newline-separated var (iterate with `while IFS= read -r x; do …;
done <<< "$VAR"`). Every value is a plain string — no JSON blob, since
  the container has no `jq` to parse one. A shared `toShellEnvKey`
  helper (in `@checkstack/automation-common`) derives the names so the
  shell editor's `$` autocomplete lists exactly what the runtime injects.

  **One syntax per field kind (editor + runtime).** `MultiTypeEditorField`
  no longer offers `{{ }}` autocomplete in `typescript` / `javascript` /
  `shell` editors, and the dispatch engine no longer template-renders
  native-code config fields (those whose `x-editor-types` is a code type) —
  so `{{ }}` can't be used in a script by accident. Text / markup editors
  (`raw`, `json`, `yaml`, `xml`, `markdown`, `formdata`) and plain string
  fields keep `{{ }}` as before. Because both the automation and
  health-check editors share `MultiTypeEditorField`, they behave
  identically.

  **Script-editor IntelliSense polish.** The code editors got a few
  ergonomic fixes so the typed context is actually usable: the suggestion
  **details panel auto-opens** (so long completion names are legible
  on-focus, not hidden behind the chevron); word-based keyword noise is
  disabled in favour of language-service + provider completions; and a
  TS/JS completion provider makes `context.artifacts.` list the in-scope
  artifact ids and **auto-convert the dot to bracket notation** —
  `context.artifacts["integration-jira.issue"]` — since those ids aren't
  valid identifiers. (Driven by a new opt-in `dottedKeyCompletions` prop on
  the editor / `DynamicForm`.)

  **BREAKING (beta):** `{{ }}` interpolation inside a script action's
  `script` field (shell or TypeScript) is no longer expanded at run time —
  read run data via the typed `context` object (TS) or `$CHECKSTACK_*` env
  vars (shell) instead. Non-script config fields are unchanged.

  Also fixes: switching a provider action in the visual editor now resets
  its config, so the validator no longer reports the previous action's keys
  as unrecognised.

- 41c77f4: feat(automation): Phase 11 — editor primitives + context type generation

  Lays the UI + type-generation groundwork for Phase 12's visual automation
  editor. Every primitive reuses the existing Monaco wrapper / template
  engine / `jsonSchemaToTypeScript` helper rather than building parallel
  infrastructure.

  **`@checkstack/automation-common` — `resolveVariableScope`**

  Pure walker that returns the in-scope `{{ … }}` paths at a given action
  position. Conservative scoping rules: linear-upstream variables /
  artifacts only (no leaking across `choose` / `parallel` / `repeat`
  branches), `repeat.index` / `repeat.item` exposed only inside a `repeat`,
  and trigger.payload modelled as a **discriminated union over
  `trigger.event`** — every payload field surfaces; ones that come from a
  subset of subscribed triggers carry a `conditionalOnTriggers` annotation
  so the picker can render an "Only when …" hint. Earlier draft used
  schema-intersection; switched to discriminated unions per review
  feedback so Monaco can narrow correctly inside event-gated branches.

  **Condition-aware narrowing.** When the path descends through a
  `choose-when`, the resolver parses the branch's `when:` expression and
  statically pins `trigger.event` to the set the condition allows —
  patterns covered are `trigger.event == "X"` (either operand order),
  `trigger.event != "X"`, `||`/`&&` of those, and `{ and: [...] }` /
  `{ or: [...] }` combinators. So an action inside
  `when: 'trigger.event == "incident.created"'` sees only the
  `incident.created` variant in scope, the `conditionalOnTriggers`
  annotation disappears, and other-trigger fields drop out entirely.
  Nested choose branches compound (intersection). Anything outside the
  covered patterns falls back to the full union — better to show every
  field than guess wrong.

  **`@checkstack/template-engine`**

  The expression AST (`Expr`, `BinaryExpr`, `MemberExpr`, etc.) is now a
  public export — the resolver's condition-narrowing walker needs to
  inspect parsed condition trees. `ParsedCondition.root` is tightened
  from `unknown` to `Expr` so consumers don't need to cast.

  **`@checkstack/automation-frontend` — `generateAutomationContextTypes`**

  Consumes `resolveVariableScope`'s output + the trigger / artifact
  registries and emits the `declare const context: { … }` TS declaration
  that `integration-script.run_script`'s Monaco editor injects via
  `addExtraLib`. The emitted shape:

  ```ts
  type AutomationTrigger =
    | { event: "incident.created"; payload: { … } }
    | { event: "incident.resolved"; payload: { … } };

  declare const context: {
    trigger: AutomationTrigger;
    artifacts: { "jira.issue"?: { key: string; … }; … };
    var: { foo?: string; … };
    repeat: { index: number; item: unknown };  // only when inside a repeat
  };
  ```

  `jsonSchemaToTypeScript` from `@checkstack/ui` is reused via a deep
  import (rather than the barrel) so the bun test runner doesn't try to
  load Monaco's Vite-only `?worker` modules during unit tests.

  **`@checkstack/ui` — new editor primitives**

  - `TemplateValueInput` — single-line `{{ }}` autocomplete input.
    Extracted from `DynamicForm/KeyValueEditor`'s previously-private
    `TemplateInput` so other editor surfaces can share it without
    rebuilding the picker UX. `KeyValueEditor` is now a one-line
    delegation; `detectTemplateContext` is also exported.
  - `VariablePicker` — hierarchical popover for the explicit "fx" /
    "Insert variable" workflow. Renders a filterable tree of
    `VariableNode`s with type chips and `Only when …` hints sourced from
    the resolver's `conditionalOnTriggers`. Defaults to a small "fx" pill
    trigger; callers can pass a custom one.
  - `TemplateInput` — high-level mode switcher: `text` mode delegates to
    `TemplateValueInput`, all other modes (`code` / `bash` / `json` /
    `yaml`) delegate to `CodeEditor` with the matching language so the
    action editor can swap widgets purely from the action's
    `x-editor-types` annotation without touching the consuming code.
  - `TemplateInputToggle` — the small "fx" pill that flips a typed input
    (number / select / date / …) into template mode and back. Auto-infers
    template mode when the saved value already starts with `{{`, so
    round-tripping a previously-templated automation works out of the
    box. Render-prop API for the typed editor so consumers keep control
    over their own input shape.
  - `ActionCard` — collapsible card that hosts a single action in the
    visual editor. Decoupled from `DynamicForm` so container blocks
    (`ChooseBlock` / `ParallelBlock` / `RepeatBlock` in Phase 12) can use
    it as a structural shell over their own children. Toggle / delete /
    drag handle are conditionally rendered on their callback's presence.

  Storybook stories shipped for each of the new primitives.

  **`@checkstack/integration-script-backend`**

  `ScriptContext` docstring and the `scriptRunConfigSchema.script` field
  description now point at `generateAutomationContextTypes` so the Phase
  12 editor wiring is unambiguous — the runtime payload type stays
  `Record<string, unknown>` (the runner can't know the trigger schema),
  but the **editor** narrows it per-automation from the subscribed
  triggers' payload schemas.

- 41c77f4: feat(automation): Phase 12 — frontend plugin (Visual + YAML)

  Ships the complete operator-facing surface for the automation platform:

  **Pages**

  - `AutomationListPage` — paginated table of every automation. Inline
    enable / disable toggle, status filter, "Runs" deep-link per row,
    trash-button delete with a confirmation modal. Rows themselves
    navigate to the edit page on click; toggle / delete cells
    `stopPropagation` to avoid the navigation.
  - `AutomationEditPage` — **Visual ↔ YAML** tab switcher; both tabs
    read/write the same canonical `definition` state, switching tabs
    first commits the active tab's edits (parsing YAML on YAML→Visual)
    so neither side ever wins by accident. Top-level metadata form
    (name, description, status toggle, mode, max_runs) sits in a side
    column. Save flow: commit active tab → `validateDefinition` RPC →
    `createAutomation` / `updateAutomation`. Parse + validation errors
    render as a destructive Alert. The "Run now" action fires
    `manualRun` with the first declared trigger and navigates to the
    resulting run detail.

    **Visual tab** ships the full editor. `AutomationDefinitionEditor`
    composes three sections — triggers, pre-run conditions, actions —
    using the Phase 11 UI primitives (`ActionCard`,
    `TemplateValueInput`, `VariablePicker`) plus a new `editor/`
    module:

    - `TriggersEditor` — per-trigger card with combobox event picker
      (`ItemPicker`), optional `id` and `filter`, and a `DynamicForm`
      for trigger config when the selected trigger declares a
      `configSchema`.
    - `ConditionsEditor` + recursive `ConditionEditor` — top-level
      pre-run gating and the same recursive editor reused inside
      `choose: when` clauses. Each level picks `expression` /
      `and` / `or` / `not`; `and` / `or` host child conditions with
      add/remove buttons; expression mode uses `TemplateValueInput`
      with inline `VariablePicker`.
    - `ActionListEditor` — drag-to-reorder via `@dnd-kit/core` +
      `@dnd-kit/sortable`. Maintains a parallel stable-id array so
      in-place edits don't churn React keys but reorders do. Add-step
      popover offers all 10 action kinds with their icons.
    - `ActionEditor` — dispatch component that picks the right
      per-kind body and wraps it in a shared `ActionCard` (icon,
      title, category badge, enable toggle, delete, drag handle).
      Header exposes a kind-swap `<Select>` that preserves
      operator-set metadata (id, description, enabled,
      continue_on_error).
    - Per-kind bodies covering every primitive — Provider (with
      `DynamicForm` over the action's `configJsonSchema`), Variables
      (KeyValueEditor with JSON-or-template parsing), Stop, Delay
      (seconds vs template toggle), WaitForTrigger (event picker +
      filter + timeout + context_key), ConditionGuard (reuses
      `ConditionEditor`), Choose (recursive when-branches + optional
      else), Parallel, Sequence, Repeat (count / for_each / while /
      until + nested sequence + max_iterations safety net).
    - **Scope-aware autocomplete.** A
      `useVariableScope({ definition, path })` hook drives template
      properties for every field — each action card knows its
      `ActionPath`, so the `{{` autocomplete + `VariablePicker` only
      ever offers paths actually in scope at that position,
      including condition-narrowed `trigger.payload.*` inside `when:`
      branches. Reuses Phase 11's `resolveVariableScope`.

    **YAML tab** — Monaco `yaml` editor round-tripping the full schema
    via `yaml.parse` / `yaml.stringify`.

  - `RunsPage` — run history for a single automation. Status filter
    buttons across the canonical `RunStatus` enum
    (`pending|running|waiting|success|failed|cancelled|skipped`), rows
    link to the run detail.
  - `RunDetailPage` — single run drill-down. Shows the run header (status
    - duration), a destructive Alert with `errorMessage` when the run
      failed, a per-step timeline with status icon + attempts + inline
      error message + collapsible result payload, the trigger payload as
      read-only JSON in Monaco, and an artifacts panel listing every
      produced artifact keyed by `artifactType`. Cancel-run button when the
      run is `running` or `waiting`.
  - `TemplatePlaygroundPage` — left/right editors for template body and
    sample JSON context, mode switcher between `template` and
    `condition`, "Render" button that calls `renderTemplate` RPC and
    shows either the rendered string (template mode) or the boolean
    result (condition mode). Parse errors come back with line/column
    info shown alongside the error message — Monaco inline markers come
    in a later polish pass.

  **Plugin entry + slot extensions**

  - `createFrontendPlugin({...})` wires every route, all access-gated
    through `automationAccess.read` and `automationAccess.manage`:
    - `/automation/` → list (read)
    - `/automation/new` → blank edit page (manage)
    - `/automation/:automationId` → edit (read, save gated on manage)
    - `/automation/:automationId/runs` → run history (read)
    - `/automation/:automationId/runs/:runId` → run drill-down (read)
    - `/automation/playground` → playground (read)
  - `AutomationMenuItems` slot extension on `UserMenuItemsSlot` adds an
    "Automations" entry to the user menu for any user with
    `automation.read`. Mirrors `incident-frontend`'s pattern of hiding
    the menu link from unauthorised users even though the route itself
    is also access-gated.
  - No `foreignSignals` declared: every signal the automation domain
    emits (`AUTOMATION_DEFINITION_CHANGED`, `AUTOMATION_RUN_*`) is owned
    by this plugin, so the auto-invalidator wires it for free.

  **Reused components, no duplication**

  Every page is built from `@checkstack/ui` primitives: `PageLayout`,
  `Card`, `Table`, `Badge`, `Toggle`, `Button`, `Select`,
  `LoadingSpinner`, `QueryErrorState`, `EmptyState`,
  `ConfirmationModal`, `Alert`, `CodeEditor`, `Tabs`, `DynamicForm`,
  `KeyValueEditor`, `Popover`, `ActionCard`, `TemplateValueInput`,
  `VariablePicker`. The visual editor's only new components are the
  ones the existing UI library deliberately doesn't ship (combobox
  `ItemPicker`, plus the automation-domain editors themselves) —
  everything else is composition.

  **New deps**: `@dnd-kit/core`, `@dnd-kit/sortable`, `@dnd-kit/utilities`
  (drag-to-reorder), already in the monorepo via `catalog-frontend`'s
  core/utilities usage; we add `sortable` because the action list needs
  the higher-level sortable abstraction.

- 4832e33: fix(automation): insert runtime-parseable `templateRef` from editor autocomplete + variable picker, with array indexing

  The automation editor's `{{ }}` autocomplete and the `fx` variable picker
  previously inserted the canonical dotted path (e.g.
  `artifact.integration-jira.issue.issueKey`), which the template engine
  cannot parse when an artifact id contains dots or hyphens, and which used
  the singular `artifact`/`var` namespaces the runtime template context does
  not expose. They now insert the runtime-parseable `templateRef` form -
  plural top-level namespace (`artifacts`/`variables`) plus bracket notation
  for non-identifier segments, e.g. `artifacts["integration-jira.issue"].issueKey`.

  - `@checkstack/automation-common`: `VariableEntry` gains `templateRef`
    (runtime-parseable insertion form) and `referenceable`, alongside the
    unchanged canonical `path`. New exported helpers `isTemplateIdentifier`,
    `appendTemplateSegment`, and `appendArrayIndex` build the form. Scope
    derivation now descends into `array` schemas, offering both the whole
    array and a representative element subtree (`tags[0]`, `comments[0].author`,
    nested `matrix[0][0]`).
  - `CompletionField` / `TemplateProperty` / `VariableNode` carry a
    `templateRef` alongside the canonical `path`.
  - The staged completion provider's field label, filter/match, insert text,
    and value-stage field lookup all operate in `templateRef` space. The
    expression tokenizer now emits bracket tokens and reconstructs the full
    `foo["bar"].baz` / `foo["bar"].list[0]` access chain (normalising single
    quotes to the stored double-quoted form, and supporting bare numeric array
    indices) so value-stage enum suggestions resolve for bracket-notation and
    indexed fields.
  - `VariablePicker` and the `DynamicForm` template inserters write the
    `templateRef` (falling back to `path` when absent).
  - Shell-env (`$CHECKSTACK_*`) name derivation deliberately keeps using the
    canonical dotted `path`, so the suggested env names stay byte-identical
    to the backend's path-based injection. Script-context type generation is
    unchanged.
  - `@checkstack/integration-script-backend`: shell-script actions now also
    expose array elements as indexed `$CHECKSTACK_*_<i>` env vars (and
    `$CHECKSTACK_*_<i>_<field>` for object elements), alongside the existing
    whole-array newline-joined var, so the runtime injects exactly the
    array-element names the editor now suggests.

- 6d52276: feat(automation): expose `trigger.actor` so automations can filter on who/what caused an event

  Every platform event now carries an **actor** - the user, application (API
  client), service (backend-to-backend), or `system` (background /
  unauthenticated) that caused it - and the automation engine surfaces it to
  automations as `trigger.actor`. This lets a trigger filter gate on the
  origin of the event it reacts to:

  ```text
  {{ trigger.actor.type == "system" }}      # auto-created by the platform
  {{ trigger.actor.type == "user" }}         # a human
  {{ trigger.actor.id == "app-deploybot" }}  # a specific application
  ```

  `trigger.actor` is available on **every** trigger - it is injected by the
  platform, not declared per trigger - and editor autocomplete + Run Script
  context types include `trigger.actor.{type,id,name}`.

  How it works:

  - **`@checkstack/common`** adds the canonical `Actor` type / `ActorSchema`
    and `SYSTEM_ACTOR`.
  - **`@checkstack/backend-api`** adds `resolveActor(user)` and a
    `HookEventMeta` envelope. The hook listener / `onHook` signature gains an
    optional second `meta` argument (additive, backward compatible).
  - **`@checkstack/backend`** wraps emitted hooks in an envelope so the actor
    travels with the payload through the distributed queue, unwrapping it
    before delivery. The RPC emit path captures the authenticated caller;
    background emits default to the system actor. Raw/legacy queue data is
    treated as a system-actor payload, so delivery stays backward compatible.
  - **`@checkstack/automation-backend`** threads the actor into the dispatch
    scope (`trigger.actor`), available to trigger filters, top-level
    conditions, and all run templates, and persisted in the run's scope
    snapshot. Manual runs are attributed to the invoking user.
  - **`@checkstack/automation-common`** / **`@checkstack/automation-frontend`**
    expose `trigger.actor` in the editor variable scope and the generated
    Run Script `context.trigger.actor` types.

  No database migration and no per-trigger schema changes: the actor rides as
  event-envelope metadata and in the run scope snapshot.

- 6d52276: feat(automation): expose `trigger.id` and reconcile the trigger scope so multiple triggers are distinguishable

  Automations with more than one trigger could not tell which trigger fired:
  the trigger id wasn't queryable, and scripts only received `trigger.event`
  (so two triggers on the same event were indistinguishable). This exposes a
  consistent trigger contract everywhere - `trigger.id`, `trigger.event`,
  `trigger.actor`, `trigger.payload` - in templates, shell, and TypeScript
  scripts.

  - **`trigger.id` is now available** in templates (`{{ trigger.id }}`) and in
    the script context (`context.trigger.id`). It is typed as the **literal
    union** of the automation's trigger ids, so it discriminates triggers -
    including two subscribed to the same `event`.
  - **Auto-generated trigger ids.** The editor now assigns a unique, log-
    friendly id to every trigger (derived from its event, e.g.
    `incident_created`, deduped as `incident_created_2`), mirroring action ids:
    seeded on the starter automation, assigned on add, and re-filled on blur.
  - **Scripts now receive `trigger.id` and `trigger.actor`.** The
    `ActionRunScope` projection previously dropped both (it only forwarded
    `event` + `payload`), so `context.trigger.actor` was typed but never
    populated - that gap is fixed.
  - **Scope key reconciled.** The internal dispatch scope now exposes
    `trigger.event` as the canonical key (matching the editor and script
    contract) instead of leaking `trigger.eventId`; `trigger.eventId` is kept
    as a back-compat alias, so `{{ trigger.event }}` now resolves in template
    fields where it previously returned `undefined`.

  No database migration: the actor and id ride in the run scope snapshot. A
  shared `deriveTriggerId` is exported from `@checkstack/automation-common` so
  the editor, generated script types, and the runtime all agree on derived ids.

- 35bc682: feat(healthcheck): expose check + system run-context to script collectors

  Script health checks can now read which check and system a run is for.
  Previously shell scripts got only a curated env whitelist and inline
  scripts only `context.config`, so a script had no built-in way to know
  its own check name or the system it was checking.

  - `@checkstack/backend-api`: new `CollectorRunContext` type
    (`{ check: { id, name, intervalSeconds }, system: { id, name } }`) and
    an optional `runContext` param on `CollectorStrategy.execute`. Optional,
    so existing collector implementations are unaffected.
  - Shell-script collector: injects reserved `CHECKSTACK_CHECK_ID`,
    `CHECKSTACK_CHECK_NAME`, `CHECKSTACK_CHECK_INTERVAL_SECONDS`,
    `CHECKSTACK_SYSTEM_ID`, `CHECKSTACK_SYSTEM_NAME` env vars (user-supplied
    `env` still wins on collision).
  - Inline-script collector: exposes `context.check` and `context.system`
    alongside `context.config`; the inline-script editor now types them for
    autocomplete.
  - Shell editors (health-check collectors and automation shell actions) now
    also suggest the user's own `env` (JSON) keys as `$NAME` completions, via
    the new exported `customShellEnvVars` helper. Keys that aren't valid shell
    identifiers are omitted.
  - Fix: the Typefox `CodeEditor` captured a stale `onChange` at editor start,
    so editing one `DynamicForm` field reverted sibling fields changed since
    mount (e.g. typing in a shell `script` field wiped an unsaved `env` value,
    or deleted a sibling automation action added after mount). The change
    handler now routes through a ref to the current `onChange`.
  - Fix: focusing a JSON editor threw "LanguageStatusService.addStatus is not
    supported" because the standalone service set omitted `ILanguageStatusService`.
    That one service is now registered via `serviceOverrides`.
  - Fix: the automation trigger card nested a `<Badge>` (a `<div>`) inside a
    `<p>`, producing a `validateDOMNesting` warning. Switched the wrapper to a
    `<div>`.
  - Local runs (`queue-executor`) and satellite runs both populate the
    context. `SatelliteAssignment` (and the `getAssignmentsForSatellite`
    RPC output) gained optional `configName` / `systemName` so the metadata
    reaches satellite-side execution; `HealthCheckService` resolves the
    system name via the catalog client.

  BREAKING CHANGE: `createHealthCheckRouter` now requires a `catalogClient`
  option (used to resolve system names for satellite assignments). Update
  call sites to pass the catalog RPC client.

### Patch Changes

- Updated dependencies [e2d6f25]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [e1a2077]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [41c77f4]
- Updated dependencies [4832e33]
- Updated dependencies [6d52276]
- Updated dependencies [6d52276]
- Updated dependencies [35bc682]
- Updated dependencies [c39ee69]
  - @checkstack/automation-common@0.2.0
  - @checkstack/frontend-api@0.6.0
  - @checkstack/ui@1.11.0
  - @checkstack/template-engine@0.2.0
  - @checkstack/integration-common@0.6.0
  - @checkstack/common@0.12.0
  - @checkstack/signal-frontend@0.1.5
