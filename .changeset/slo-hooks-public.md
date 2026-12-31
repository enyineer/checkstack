---
"@checkstack/slo-common": minor
"@checkstack/slo-backend": major
---

The public SLO hooks move to `@checkstack/slo-common`, `slo.weekly.digest` is renamed, and `slo.achievement.unlocked` is now actually emitted.

BREAKING CHANGES:

- `sloHooks` is no longer exported from `@checkstack/slo-backend`; import it from `@checkstack/slo-common`. Its members are renamed to `sloHooks.achievementUnlocked` (was `sloAchievementUnlocked`) and `sloHooks.weeklyDigestGenerated` (was `sloWeeklyDigest`).
- The hook `slo.weekly.digest` is now `slo.weekly-digest.generated`. The old id is kept as a legacy id, so deliveries queued under it still drain into the same consumers. The automation trigger id `slo.weekly.digest` is unchanged.

Also:

- `slo.achievement.unlocked` was registered as a trigger and an integration event but never emitted. It now fires for each newly unlocked achievement when a system recovers.
- Every SLO objective write announces `core.resource.created|updated|deleted` for `slo.slo` (ids and `changedFields` only): RPC and AI tools, the GitOps `SLO` kind (they share one write path), and objectives deleted with their system. A no-op update or a delete of a missing objective announces nothing.
