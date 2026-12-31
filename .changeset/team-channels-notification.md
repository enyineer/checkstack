---
"@checkstack/notification-common": minor
"@checkstack/notification-backend": major
---

Team channels. Team managers (and notification admins) add shared destinations for a team through any strategy that serves teams, verify each with a code sent to it (5 sends per team per minute), and let the team follow, mute and unfollow resources like a person. A team channel receives only notifications the team can read, right away (no quiet hours or digests), threaded per channel and idempotent per notification. Addresses are stored in the encrypted config store. New procedures: `getTeamChannelAccess`, `listTeamChannelStrategies`, `searchTeamDestinations`, `listTeamChannels`, `createTeamChannel`, `updateTeamChannel`, `deleteTeamChannel`, `sendTeamChannelCode`, `confirmTeamChannel`, `getTeamFollowStates`, `setTeamFollow`, `unfollowTeam`, `listTeamFollows`, plus the `notification.proposeTeamChannel` AI tool with a whole-draft dry run and a `team-channels` guidance section.

Alert types may declare `readRules`: a person needs the rule to receive them, a team needs a current manager who holds it. Anomaly alerts now require the anomaly feed read rule.

BREAKING CHANGES:
- `NotificationResourceAccessResolver.filterReadable` receives `principals: NotificationReadPrincipal[]` (people `{ kind: "user", userId, accessRules? }` and teams `{ kind: "team", teamId }`) instead of users, and keys its result by `principalKey(principal)`. Answer teams from the team's own grants (`auth.filterTeamReadable`) or use `createRuleGatedAccessResolver` for rule-only targets.
- A notification target that has no resolver and no governed parent is no longer delivered to teams.
