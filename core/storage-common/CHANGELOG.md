# @checkstack/storage-common

## 1.0.1

### Patch Changes

- Updated dependencies [20d9252]
  - @checkstack/common@1.0.1

## 1.0.0

### Major Changes

- fe5dedc: Every test-connection RPC (integration, secrets, telemetry, auth strategy, storage probe) now returns `{ ok, message, details?, durationMs? }`.

  BREAKING CHANGES:

  - Integration `testConnection` / `testProviderConnection` return `ok` instead of `success`, and `message` is always present.
  - The shared connection-test panel types come from `@checkstack/common`.

- fe5dedc: @checkstack/storage-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

  BREAKING CHANGES:

  - No longer exported, because no plugin used them: `Sha256Schema`.

  Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.

- fe5dedc: Storage adapters are identified by plugin-qualified ids and the default adapter of a size class is declared, not named. `StorageAdapterIdSchema` accepts `<pluginId>.<id>`; `AdapterCapabilities` gains `defaultFor` (the size classes the adapter is the platform default for).

  BREAKING CHANGES:

  - `DEFAULT_SMALL_ADAPTER_ID` is removed: the adapter that declares `capabilities.defaultFor: ["small"]` is the default.
  - Adapter ids on the wire are qualified (`storage-postgres.postgres`, `storage-local.local`, `storage-s3.s3`; were `postgres`, `local`, `s3`), and `capabilities` carries `defaultFor`. The saved class selection, the `adapter.<id>` settings rows and every stored object row are migrated.

- fe5dedc: Moving files to another storage skips files the old storage no longer has and
  lists them, instead of stopping. The clean-up no longer deletes a file that was
  stored again or reused recently, and file listings no longer repeat or skip
  entries.

  BREAKING CHANGES:

  - `MoveState` has the new required fields `missing` and `missingObjects`. Set them in code that builds a `MoveState`.
  - `StoredObject` has the new required field `lastUsedAt`. Set it in code that builds a `StoredObject`.

### Minor Changes

- fe5dedc: Adopts the required plugin titles, access rule labels, automation categories, collector instance nouns and required problem stories (see the BREAKING CHANGES changeset `problem-story-required-names`): every plugin declares a title, a resource label and (where it contributes problems) a story on each bad report, and health-check stories name their entries in the collector's own noun. Stream health checks link to their stream from the problem story.
- fe5dedc: An optional secret that was never saved no longer reads as "stored" on an edit page. Each read view now lists the secret fields that really hold a value, and only those are kept when a secret input is left blank. `@checkstack/backend-api` exports `storedSecretFieldsOf`.

  Contract additions: `storedSecretFields` is a new field on the integration connection view, on `getDeliveryStrategies`, on `getStrategies` (sign-in methods) and on the storage adapter info; `storedAddressSecretFields` is new and required on a team channel.

- fe5dedc: Every AI tool now has a REQUIRED, plugin-written human title, and the platform no longer guesses a tool's name from its id.

  `ai.title` is required on every contract `ai` exposure (`AiReadTool` and `AiWriteTool`), `AiTool.title` and `AiToolDescriptor.title` are required, and every shipped tool (638 projected from contracts, 33 hand-authored) now names itself ("List systems", "Search documentation", "Propose a health check"). The chat status line, the confirm and applied cards and the MCP `title` show it. The chat resolves titles through the new `getToolTitles` read, and a tool the registry no longer knows (an old stored conversation) shows as "Unknown tool", never its id. Stored conversations still render.

  `bun run check:ai-surface` and `scripts/display-name-required.test.ts` now fail on a tool with an empty title, a title that is just the id (or the id read as words), an identifier-looking title, or a title another tool already uses.

  BREAKING CHANGES:

  - `title` is required on `ai: { effect, ... }` (read, mutate and destructive tools) in every contract, on `AiTool` / `RegisteredAiTool`, and on `AiToolDescriptor`.
  - `defineSettings({ ai })` takes `{ get: { title, description }, update: { title, description } }` instead of two description strings.
  - ai-backend: `humanizeToolName` is removed; `describeMcpTool` uses the tool's own title.
  - ai-frontend: the id-to-label tables (`toolActivityLabel`, `KNOWN_LABELS`, `ACTION_VERBS`) are removed; `ConfirmCardView` and `AppliedCardView` take a required `toolTitle`.
  - ai-common: new `getToolTitles` RPC (`ai.chat.use`).

- fe5dedc: New platform plugin: blob storage. Features keep large and small files in one place instead of each inventing a store. Objects are content addressed (SHA-256), streamed end to end (never buffered whole), verified while they are written, grouped in per-feature namespaces and in two size classes (`small`, `large`) that each have their own adapter. Large files never go into Postgres: until an administrator chooses an adapter, features get a clear "No large-file storage is configured" state.

  - **Contract (`storage-backend-api`):** `StorageService` (`registerNamespace`, `put`, `get`, `getBytes`, `head`, `has`, `delete`, `list`), the `StorageAdapter` / `StorageBackend` contract with capability flags (`maxObjectBytes`, `supportsMultipart`, `sharedAcrossPods`), `storageAdapterExtensionPoint`, typed errors and stream helpers (`Sha256Accumulator`, `verifySha256Stream`, `bytesToStream`, `streamToBytes`).
  - **Platform (`storage-backend`):** the object index records which adapter holds each object, so changing the adapter is safe and reads stay correct while objects move; a pod-safe move job (verified copy, compare-and-set index flip, resumed after a crash by exactly one pod); per-namespace clean-up of unreferenced objects behind a grace period; a per-pod visibility check for shared folders; adapter settings stored encrypted in Postgres, secrets may be `${{ secrets.NAME }}` references.
  - **Settings page (`storage-frontend`):** Settings > Platform > Storage with the adapter per size class, the adapter library (requirements, pros and cons), a connection test (write, read, verify, delete), usage per feature, move progress, clean-up and per-instance folder visibility. Management is global only (no team scoping).

  State and scale: every piece of state (adapter selection and settings, object index, move progress, clean-up result, pod reports) is in Postgres, so any pod answers the same; adapters and namespaces are code registered identically on every pod.

### Patch Changes

- fe5dedc: Follow the new names of the plugin contracts

  Built-in plugins register with the final names of the 1.0 contracts. Nothing changes for operators: ids, stored data and the API stay the same.

- fe5dedc: The assistant asks before it tests something or takes something away.

  - Tools that contact an address you did not configure, or that run code the assistant wrote, are no longer "reads" that run without a question: trying a health check draft, testing a connection, a sign-in method, a phone provider or a telemetry source, probing a URL and testing a script now show a card in approve mode. The assistant reads the outcome after you approve and continues with your question.
  - A health check test that uses a stored secret, runs a script or tries a change to a saved check always needs your yes, also in auto mode.
  - Changes that delete data, take access away or install code always need your yes, for example replacing a user's roles, shortening how long data is kept, installing a plugin or a script package, and replacing a secret's value. They are not available to unattended AI actions or to MCP connections limited to "Create and change".
  - Plugin authors can mark single inputs of a tool this way with `destructiveWhen` on the `ai` metadata, built with `whenInput` from `@checkstack/common`; `aiCallEffect` gives the effect of one call. `defineSettings` accepts an `effect` for its update tool.
  - An AI action in an automation no longer has the "Probe a URL" tool.

- fe5dedc: Storage settings do what the page says, and a full disk no longer leaves damaged files.

  - The access keys of S3 storage can be references to named secrets (`${{ secrets.S3_SECRET_KEY }}`). They are read when the storage is used, a missing secret is named in the connection test, and the Secrets page lists the storage as a user of the secret.
  - When you save or test storage settings with a new address, enter the access keys again. Saved keys are only sent to a new address, and a secret can only be named, by people with the permission "Use secrets in configuration".
  - A field that you empty, such as the S3 endpoint or the folder in the bucket, is cleared. Before, the old value stayed.
  - The local folder refuses a file that did not fit on the disk completely. A stored file with the wrong size counts as missing and is stored again.

  For plugin authors: `@checkstack/secrets-common` exports `findAddedSecretReferences`.

- fe5dedc: Storage namespaces carry a display title (optional title in registerNamespace, else the humanized id); the Storage page shows it instead of the plugin id.
- fe5dedc: Messages about missing file storage name the real page, **Settings > Platform > Storage**.
- fe5dedc: Remove a stale `checkstack.engines` range (`^0.149.0`) that excluded Checkstack 1.0, so the package could not be published for the release candidate.
- fe5dedc: A new plugin always gets one copy of what it shares with the platform.

  `react`, `react-dom`, `react-router` and `@tanstack/react-query` are peer dependencies with a caret range now, instead of dependencies pinned to one version. A plugin that installed a newer React 19 got a second copy, and its first test failed with "Invalid hook call". The `@orpc/*` and `better-auth` packages are pinned to the exact version the platform is tested with, so a new release of one of them cannot break new plugins.

  For plugin authors: scaffolded plugins need no change. A package that imported React without declaring it has to add it to its own dependencies.

- fe5dedc: The progress bar of a file move has a name for screen readers, the section links of the GitOps file reference are easier to hit, and the instructions for AI clients fit their size limit again.
- fe5dedc: The instructions an MCP client receives fit its limit of 4096 characters again, so the last task guides are no longer cut off. The API description of `testAdapter` has a one-line summary.
- fe5dedc: Turning large-file storage off no longer waits for the 24-hour clean-up grace period: files no feature references any more (for example a speech engine upload whose engine was uninstalled) are deleted first, and only files a feature still uses block it. The clean-up also treats a file exactly as old as the grace period as eligible.
- fe5dedc: Times, durations, file sizes and names read the same on every page: "5 min ago", "1 min 30 s", "12.4 MB", the 12 or 24 hour clock of the viewer. Every background job of the platform has a readable name in the job table, and every kind of thing has a proper plural.
- fe5dedc: The same sentence reads the same everywhere.

  - Questions: "Delete Payments?", what is lost, "This cannot be undone.", and a button that repeats the verb. Delete, Remove, Revoke and Disconnect are used for what they mean.
  - "Could not load the systems.", "Enter a name.", "Choose a system.", "Changes saved.", "Team created." and "Could not delete the team" have one form each.
  - "New" opens an editor, "Create" saves it, "Add" puts an existing thing on a list. An editor is titled with the name of the thing it edits.
  - A missing value is a dash everywhere, with "No value" for screen readers.
  - Error messages end with a full stop, and all text is American English.

- fe5dedc: Storage settings no longer let you lose files by accident:

  - A storage option is tested before Checkstack switches to it. If the test fails, nothing changes.
  - Changing the folder or bucket of an option that already holds files asks first, because those files would no longer be found.
  - The page says that your choice applies to new files and that stored files stay readable until you move them.
  - Plain words everywhere: storage option, small and large files, server. "Postgres" is now "PostgreSQL".

- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
- Updated dependencies [fe5dedc]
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
