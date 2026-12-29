---
"@checkstack/notification-backend": patch
---

One notification channel whose stored settings cannot be read no longer blocks the others.

Team channels can be listed, created and changed, sign-in codes and mails to status page subscribers go out over the channels that work, and the check for people no channel reaches leaves out only the broken channel. A failed delivery that is tried again is not lost when the server stops in between, and a code confirms a team channel only while its address is unchanged.

Your own list of personal channels still opens when the settings of one of them cannot be read, and one person's unreadable preference no longer hides the addresses of others.
