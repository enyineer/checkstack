---
"@checkstack/notification-teams-backend": minor
"@checkstack/notification-backend": patch
---

Microsoft Teams notifications arrive.

The channel could be connected but never delivered a message. Checkstack now messages people as a bot. To use it:

1. Create an Azure Bot that uses the app registration you already have, and add the Microsoft Teams channel to it.
2. Publish a Teams app with that bot and install it for your people.
3. Correct the redirect URI of the app registration. The setup instructions of the channel show it.
4. Ask everyone who connected Teams before to connect again. Their old connection does not say who they are, so it now shows as not connected.

The app registration no longer needs the `Chat.ReadWrite` permission. For any channel with an account link: a sign-in that does not say who signed in is refused instead of stored.
