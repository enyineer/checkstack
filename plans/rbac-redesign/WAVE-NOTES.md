# Wave notes (coordinator)

## Wave 1 frontend drift: open items carried forward
- `myManageableTypes` (auth-backend relation-tuple-store.ts:308) ignores viewer grants, so read surfaces (secrets read route, status-page list, incident/maintenance detail, hub gates) stay hidden for viewer-only teams. Fix in wave 4 (teams) or the post-wave-1 fixups.
- `resolveProcedureGate` (core/common procedure-gate.ts) drops the procedure's own feature rule for `parentScope` procedures; backend rpc.ts ~511 may not enforce it either. Verify and fix: a parentScope procedure needs feature rule AND parent access.
- `listDashboards`/`getDashboard` and `listObjectives` are `global: true`: team viewers can't use those pages. Switch to post-filter/typeScoped, then add `manageCapability` to SLO overview, dashboards, dependency map routes.
- D7 integrations (`listConnections`/`listProviders` need manage) and script-packages (lists need manage): add read-level list procedures, then open the pages read-only.
- Triage source labels: frontend uses a typed table with TODO(access-redesign) until the backend `getIssues` label field lands.
- Storybook not checked for changed components.
- Docs edited (teams-and-access, create-a-team, users-and-teams): regenerate docs index + ai-backend changeset at wave end.

## Graceful shutdown: open items
- Verify a real boot + SIGTERM drain (coordinator, at wave 1 end): `export default {fetch, websocket}` became an explicit `Bun.serve`.
- No "going away" close frame for WebSocket clients; SSE streams (AI chat) cut after the 10s drain.
- Candidates to adopt `registerShutdownHook`: healthcheck buffering, telemetry and log/metric/trace ingest writers, anomaly/slo evaluators, notification batching, signal-backend sockets, any `setInterval` in init without a stop.

## Wave 1 core model: open items
- Rule-check copies left (excluded paths): catalog-backend system-hub/source-access.ts (74,89,121,125), incident-backend reference-access.ts (48,64) + read-visibility.ts (83), maintenance-backend read-visibility.ts (81), ai-backend resolver.ts (68), triage-common rule-grant.ts, slo-backend read-access.ts. Switch to `isRuleGranted` after the backend agent finishes.
- triage-backend gate.ts:209 must use `teamActionForLevel`.
- `teamActionForLevel` maps operate -> team manage (fail closed) until the team Responder role exists (wave 4).
- `check:capabilities` not in CI yet; turn on `--strict` after wave 2.
- `bun run test <path>` runs the whole suite (path filter ignored by scripts/run-tests.ts) - investigate.
- Shutdown verified on a real boot: SIGTERM -> all steps, exit 0 in <1s, 9 plugins ran hooks, 0 failed (after fixing `onHook` returning a Promise instead of an unsubscribe function, `plugin-on-hook.ts`).
- Seen at boot (unrelated, check later): script-packages "Blob integrity check failed for @types/lodash@4.17.24 ... Refusing to seed" in the dev DB.

## Wave 2 platform agent: carried forward
- pluginmanager + api-docs capabilities exist but aren't registered: need `registerCoreCapabilities(pluginId, caps)` in core/backend plugin-manager.ts + two calls next to `registerCoreAccessRules` in core/backend/src/index.ts. The agent's edit was DENIED by the auto-mode classifier; surfaced to the maintainer, not done by the coordinator without their OK.
- Regenerate api snapshots (auth.myManageableTypes gained optional input) once typecheck builds.
- Conformance test failing on dependency (`listDependencies`, `getNodePositions`, `saveNodePositions` lack instanceAccess) - monitoring agent's area, check at wave end.
- Rule id mapping (for wave 3 migration): auth.users.create.manage -> auth.users.manage; auth.roles.{create,update,delete}.manage -> auth.roles.manage (auth.roles.manage changes meaning: now role CRUD); ai.skill-create.manage -> ai.skill.manage. Merges widen roles holding only one split rule.
- Check whether `isDefault` is re-applied to an existing Users role at startup (ai.chat/skill/memory.read became default). Moot once wave 3 replaces Users with Viewer.

## Wave 2 monitoring agent: carried forward
- Rule id mapping: triage.acknowledgement.manage -> triage.issues.operate; dependency.map.read (deprecated, unenforced) -> dependency.dependency.read (drop the old id in wave 3).
- Shell Home/navigation must render the triage Home view for guests when the Anonymous role holds View issues (outside its packages) - wave 5 guest UI, or wave-end fixup.
- check:api-stability: auth `myManageableTypes` optional input flagged as breaking + stale auth/dashboards snapshots - reconcile at wave end (no --accept-breaking).
- Stale comment in core/e2e/tests/dependency.spec.ts mentions dependency.map.read.
- Root `bun run lint` fails on missing plugins/_test-scaffolds/scaffoldtest-backend/drizzle.config.ts - investigate at wave end.
- Decisions: health check configuration read is an OPERATE capability (Viewer = status only); anomaly mute is personal (view); testCollectorScript stays manage (runs user code).

## Wave 2 build agent: carried forward
- Rule id mapping: secrets.secret.use.manage -> secrets.secret-reference.operate (holdsSecretUseRule accepts both until wave 3 migrates; then drop the old id). New: automation.automation.operate, integration.integration.operate/read, telemetry.source.operate, telemetry.source-credential.manage (admin; team grant alone no longer rotates), gitops.provider.operate, logstream.stream.operate.
- New dep edge automation-common -> integration-common (bun.lock hand-edited; frozen install passes) - re-verify with `bun install` at wave end.
- No React tests for the newly gated buttons; api snapshots for its plugins not regenerated (blocked on auth) - wave end.
