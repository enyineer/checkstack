---
"@checkstack/integration-teams-backend": minor
---

Automation messages reach Microsoft Teams channels.

A Teams connection now holds the URL of a Teams workflow, which posts to the channel it was made for. The app registration it used before could not work: Microsoft does not let an app post channel messages on its own.

What to do if you have a Teams connection:

- In Teams, open the menu next to the channel, choose **Workflows**, add the template that sends webhook alerts to a channel, and copy its URL.
- Edit the connection under Settings > Organization > Integrations and paste the URL. Until then, a step that uses the connection fails and says so.
- Create one connection for each channel. The "Post Teams message" step no longer asks for a team and a channel; the connection decides.
- The app registration in Microsoft Entra is no longer used by this connection.

The Teams message a step produces now holds `connectionId` and `sentAt` instead of `messageId`, `teamId` and `channelId`, because a workflow does not tell the id of the message. When Teams limits the rate, the step reports when it can be tried again.
