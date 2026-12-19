---
"@checkstack/backend-api": minor
---

New `env.registerServiceFactory({ ref, factory: ({ consumer }) => service })` for a plugin-provided service that is bound to each consuming plugin (the way the logger and the event bus are bound). The storage platform uses it so the namespace a plugin registers belongs to that plugin.
