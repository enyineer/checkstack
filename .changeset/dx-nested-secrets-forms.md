---
"@checkstack/ui": minor
"@checkstack/ai-common": patch
"@checkstack/voice-common": patch
"@checkstack/voice-backend": patch
"@checkstack/voice-frontend": patch
---

Config forms show the "A value is stored" state for secrets at any depth: in groups, list items, record entries and variants. The state follows a list item that moves, and disappears where saving a blank field would not keep the secret. A record of secrets is edited with one masked field per entry instead of a JSON editor. The AI confirmation card hides a secret in every variant of a config.
