---
"@checkstack/common": minor
"@checkstack/ai-backend": minor
"@checkstack/ui": patch
---

`registryConfig` accepts `typeKey` (a sibling key naming the part) for configs inside array items, and the AI dry run validates such configs per item. `field.duration` accepts `integer: true` to keep a whole-unit field whole. `DynamicForm` accepts `idPrefix`.
