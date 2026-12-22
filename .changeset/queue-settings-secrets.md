---
"@checkstack/backend": patch
"@checkstack/queue-api": minor
"@checkstack/queue-backend": patch
"@checkstack/test-utils-backend": patch
---

Keep the stored queue password when the queue settings are saved without typing it again.

The settings form never shows a stored password. Saving, or testing the connection, with the field left blank used to run the backend without a password until the next restart. The stored one is used now. `QueueManager.getRedactedConfig` returns a backend's stored configuration without its secrets; it is read from where it is saved, so the settings page shows the configuration in use instead of an empty form.
