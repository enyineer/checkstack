---
"@checkstack/backend-api": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-backstage-backend": minor
"@checkstack/ai-backend": patch
---

Team channels and personal channel identities work together.

- `NotificationStrategy` takes both address types: `NotificationStrategy<TConfig, TUserConfig, TLayoutConfig, TTeamAddress, TPersonalAddress>`. A strategy can declare `team` and `personal` side by side and serve people and teams through the same `send()`.
- Backstage serves teams: a team channel's address is a Backstage group entity ref (`group:<namespace>/<name>`), and the picker searches the catalog's groups. Backstage delivers each alert and the verification code to every member's inbox.
- Team delivery now passes `alertType` and `thread.key` on the payload like personal delivery, so channels with topics or in-place updates (Backstage `topic` and `scope`) behave the same for teams.
- "Send me a code" during account linking can also deliver to a personal channel address (for example a Backstage user), but only one the person proved themselves by signing in or typing a code. Admin-vouched, imported or guessed addresses do not count.
- Docs index regenerated for the Backstage team channel section and the combined strategy generics.
