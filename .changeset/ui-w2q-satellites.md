---
"@checkstack/satellite-frontend": minor
"@checkstack/satellite-common": patch
"@checkstack/satellite-backend": patch
"@checkstack/satellite": patch
---

The command that starts a satellite is complete: the address of Checkstack, the client ID and the token are filled in and quoted, so you can paste it as it is. Change the address in the dialog when the other network uses another one. "Rotate token" is now "Replace token", and it shows the same full command, which also removes the old container.

The list and the edit dialog name the satellite when it cannot run a check type, for example "EU West has no browser installed.", and say what to do. A token that could not be replaced, or a satellite that could not be saved, says why in the dialog.
