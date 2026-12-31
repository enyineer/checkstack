---
"@checkstack/satellite-backend": minor
"@checkstack/satellite-common": minor
---

Replacing a satellite's token or deleting the satellite now also ends the connections that are already open, on every server. A satellite may report only for the environments it was given, not just for the check and the system.
