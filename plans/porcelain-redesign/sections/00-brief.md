# Porcelain redesign: shared brief for planning agents

Repo (git worktree, read-only for you): /Users/nicoenking/Development/Projects/node/checkstack/.claude/worktrees/checkstack-design-navigation-2c2c1a
Project rules: read `CLAUDE.md` and `.claude/rules/*.md` in the repo. They are binding (AI parity, dependency direction, RLAC gating, docs + docs-index, changesets as minor with BREAKING notes, tests via `bun run test`, typecheck references, performance/isLowPower, opaque surfaces, query invalidation).

Design source of truth (HTML mockups, inline styles; `{{x}}` holes are filled by the JS at the bottom of each file):
/private/tmp/claude-501/s/689765543726/scratchpad/canvas/project/R3System.dc.html (system page, down state, light; `theme` prop gives dark)
/private/tmp/claude-501/s/689765543726/scratchpad/canvas/project/R3Home.dc.html (Home triage)
/private/tmp/claude-501/s/689765543726/scratchpad/canvas/project/R3Signals.dc.html (Explore > Signals, collapsed sidebar)
/private/tmp/claude-501/s/689765543726/scratchpad/canvas/project/R3Settings.dc.html (Settings > Organization > Secrets)
/private/tmp/claude-501/s/689765543726/scratchpad/canvas/project/R3Wall.dc.html (wall screen / kiosk)
/private/tmp/claude-501/s/689765543726/scratchpad/canvas/project/R3Foundations.dc.html (tokens, glyphs, type, rules)
Research report behind the IA: /Users/nicoenking/Development/Projects/node/checkstack/.claude/worktrees/checkstack-design-navigation-2c2c1a/reports/Observability platform navigation patterns.md (sections from line 54 on).

## Information architecture (target)
Sidebar (labelled, dockable, collapsible to an icon+label rail; never icon-only):
- Starred, Recent (top band; per user)
- Home: triage queue of current problems (failing checks, SLO burns, anomalies, open incidents, log-pattern alerts, failed automations), deduplicated and GROUPED BY SYSTEM, worst first, scoped Mine / My teams / All from catalog ownership; Acknowledge / Snooze per system; "My tasks" strip (incident follow-ups, maintenance soon, on-call); healthy systems fold to one line. The configurable home dashboard becomes a swappable alternative view, not the default.
- Systems: catalog table + preview drawer; Groups; Environments; Dependency map
- Monitors: Health checks, SLOs, Anomalies (rules + a list of all detected anomalies; new page)
- Incidents: Incidents, Maintenance, Status pages
- Explore: Dashboards; Signals (ONE explorer with Logs / Metrics / Traces tabs over all streams; queryless first, "Open as query")
- Automations: automations, runs, templates; assistant skills and memory
- Settings (bottom, one searchable area): Personal (profile, notifications incl. subscriptions, appearance/density/performance, API tokens) / Organization (teams and access, notification routing, secrets, integrations, GitOps, telemetry sources, auth settings) / Platform (queue and cache, script packages + sandbox, satellites, plugins, API docs and developer tools, kind registry). Each group labelled with who can see it.
Rules: every route declares its IA parent node; breadcrumbs come from the IA tree, not history; separate "Back to <origin>" for cross-area jumps; no orphan /x/config routes (config becomes a Configure tab/section beside its working view); no catch-all bucket; one name per object (glossary); old routes redirect.

Top bar (identical on every page): ⌘K search (systems, objects, pages AND settings/sub-features), live/freshness marker ("Live · updated 8s ago" / "Paused at 14:22"), Environment picker (global default, in URL), Time range (in URL; hidden on Home and Settings), Assistant toggle (right panel, page-aware), notifications bell (personal messages only), account menu. No "Create" primary competing with page actions.

System page = hub: breadcrumb (Systems / Group: X / name), title + status badge (glyph + word), meta line with owner and per-environment status, actions "Ask about this system" + overflow (Declare incident inside when one is open). When not healthy: outage banner (down for/since/env; failing check, regions, last result; linked incident + last update; reach = dependent systems + status page components) with Acknowledge + state-aware primary ("Open INC-208" if linked, else "Declare incident"). One row of plugin-contributed tabs shown only when the plugin has content: Overview, Health checks, SLOs, Incidents, Anomalies, Signals, Dependencies, Dashboards, Automations, Settings (pinned right). Tab counts: problem counts as red outlined box ("1/4"), totals grey. Every tab links to the global index pre-filtered, and back. Right rail: Owner and on-call, Depends on (problems first), Affected downstream, Recent changes (GitOps syncs, check edits, automation runs, maintenance).

Wall screen: `?kiosk` on Home/dashboards: no chrome, dark, 64px KPIs, system tiles with heartbeat strips, clock + freshness, Esc exits.

## Visual language ("Porcelain, a calibrated instrument")
Fonts: Atkinson Hyperlegible Next (400/500/700) UI, Atkinson Hyperlegible Mono (400/500) for identifiers, times, numbers only. `font-variant-numeric: tabular-nums slashed-zero` on metrics; units muted at 0.6-0.75em.
Scale px/lh: 12/16, 13/18, 14/20 body, 16/22, 20/26, 26/32 h1 (700), 40/44 KPI, 64/68 wall.
Tokens (light / dark): ground #F3F3EF/#121416, surface #FCFCFA/#1A1D20, inset #ECECE6/#22262A, ink #17191C/#E8E9E6, muted #575C64/#9EA3AB, border #DCDCD4/#2E3338, border-strong #B8B9B0/#464C53, accent (cobalt) #24409E/#93A6F2, up #1E7A55/#44C08A, degraded #B56A00/#E6A73E, down #C42A1C/#FF6F61, maintenance #7A7F87/#8A9099 (+hatch). Info/unknown = neutral, never blue.
Status glyphs (shape first): Up filled square; Degraded half-filled square (border + bottom half); Down diamond (rotated square, heaviest); Maintenance hatched square; No data dashed outline; Paused two bars. Every status colour travels with its glyph.
Heartbeat strip: one tick per bucket, up 6px at 55% opacity, degraded 12px, down full height (20px), maintenance full-height hatch, no data 1px dot; time axis below.
SLO: graduated ruler (ticks 25/50/75) with remaining budget in STATUS colour, not accent.
Mark: ink square with a check notched out; favicon/app mark switch to the worst-status glyph.
Rules: accent only for links, focus ring (2px, offset 2px), selection, current tab/nav; never for status or big fills. One filled ink button per view. Radius 4px controls, 6px cards, 0 glyphs/strips. Borders build structure; only floating layers get a shadow. No gradients, glow, blur, aurora, violet, left-border cards, emoji, uppercase mono eyebrows. Sentence case everywhere. 4px grid; 32px controls; 34px nav rows.
REMOVE: AmbientBackground aurora blobs + glow grid, aurora icon gradient strokes, pulse-glow search, backdrop-blur header, violet primary, card drop shadows.

## Output format for your section
Write markdown to the path given in your prompt. Required headings:
1. Current state (facts with `path:line` citations; no guesses)
2. Target state
3. Work breakdown: ordered tasks, each with files/packages touched, new/changed APIs (exact names and shapes), tests to add, docs pages to update, changesets, AI-parity work (meta.ai, tools, guidance), and an effort size (S/M/L)
4. Cross-team dependencies (what must land first, what other sections rely on)
5. Risks, migration and backwards-compat (redirects, plugin API breaks, BREAKING changeset notes)
6. Open questions for the maintainer
Be exhaustive within your scope; list EVERY affected file/route/component you find (tables are fine). Do not edit the repo.
