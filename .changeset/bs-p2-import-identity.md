---
"@checkstack/backstage-common": minor
"@checkstack/backstage-backend": minor
"@checkstack/backstage-frontend": patch
---

Backstage import, team sync, identity linking and the link review fixes (phase P2).

- `@checkstack/backstage-common`: the `backstage` import provider config form and pure import logic (allow-list selection, the folded entity name from `backstage:<namespace>/<kind>/<name>`, the synthesized System manifest, the dry-run plan); the team-sync dry run (never removes a manual member); the identity decision logic (only the OAuth connect is proven, same-IdP and directory matches are vouched, an ambiguous directory key never links) with the identity audit-log entry schema; the readable link source (`describeLinkSource`) and the pinned "Reject link" glossary.
- `@checkstack/backstage-backend`: the `backstage` GitOps provider type and catalog scraper, registered through `gitopsProviderTypeExtensionPoint` (provenance, ownership, the sync lock and orphan handling are the shared machinery), and the import AI guidance.
- `@checkstack/backstage-frontend`: the review's "Why" column renders a readable, linked source, and the claim action says "Reject link".
