---
"@checkstack/backend-api": minor
---

`NotificationStrategy` gets an optional `team` field (`NotificationTeamDestination`): a versioned team address, a secret-free `describe`, `toRecipient` mapping the address onto `send()`'s `contact` and `userConfig`, an optional destination picker (`list`) and instructions. Strategies that declare it can serve team channels.
