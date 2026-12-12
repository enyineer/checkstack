---
"@checkstack/backstage-common": minor
"@checkstack/backstage-backend": minor
---

Backstage component-to-system linking on the Checkstack side (phase P1a).

- `@checkstack/backstage-common`: the `backstageContract` (report a link, list the review, reject/restore a claim, accept a suggestion, read one claim), the review schemas, and the Backstage links settings page under Organization.
- `@checkstack/backstage-backend`: the persisted component-to-system link store with the audited ignore list (new migration), the review/reject procedures, and the entity-link provider the embed platform resolves `embed.resolveEntityLinks` through (annotation links scoped per viewer, name suggestions never applied automatically).
