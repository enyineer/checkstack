---
"@checkstack/notification-common": major
"@checkstack/notification-backend-api": minor
"@checkstack/notification-backend": minor
"@checkstack/notification-frontend": minor
"@checkstack/notification-smtp-backend": minor
"@checkstack/notification-backstage-backend": minor
"@checkstack/ui": minor
---

A delivery channel says whether it works.

- Notification routing shows **Working**, **Not working** with the reason, **Not set up**, **Off** or **On, not used lately**, read from the last deliveries. A channel that is on but lacks its server address no longer looks ready.
- A strategy can say whether a valid config has all it needs, with the optional `isConfigured`. Email and Backstage do.
- Adding a team channel asks for one thing at a time: no errors before you typed, one button for the code, and leaving asks only when something would be lost.
- `ConnectionTestPanel`: `idleHint` takes JSX, and the button moves below the text on a phone. `EditorPage`: the next step of a wizard starts without errors.

BREAKING CHANGES:

- Each entry of `getDeliveryStrategies` has the new required fields `configured` and `delivery`. Add them where you build such entries yourself, for example in test data.
