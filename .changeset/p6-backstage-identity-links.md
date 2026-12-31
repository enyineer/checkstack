---
"@checkstack/auth-common": patch
"@checkstack/backstage-common": minor
"@checkstack/backstage-backend": minor
"@checkstack/backstage-frontend": patch
---

Backstage link P6 fixes: the annotation-link reporter, the identity-mapping
service scope, the home-widget identity resolution and the link-source
allow-list.

- `auth.listUserIdentityFacts` now admits the `backstage` service, and a scope
  refusal is no longer swallowed as "no accounts" (a refusal surfaces loudly).
- The Backstage backend reports every entity carrying `checkstack.dev/system-id`
  as an annotation link, on a schedule and after every catalog sync; systems an
  import created get an `imported` provenance link. The provenance read pages
  with the pagination contract's maximum (100) instead of asking for 500 in one
  request, which the contract rejected at runtime so the post-sync hook stored no
  imported link. A `home` widget resolves the
  viewer's "my systems" from their Checkstack identity (the systems their teams
  own or edit, plus the systems they follow, intersected with what they can
  read) instead of a non-existent link on their user entity ref.
- The automatic post-sync team sync writes a `team-sync-applied` identity audit
  entry with the `service:backstage` actor, exactly like the manual apply.
- `confirmIdentityMapping` re-runs the plan and drops a match the matcher would
  call ambiguous, so "ambiguous never links" holds at write time.
- A link location and its rendered source URL are scheme-checked
  (`http`/`https`/`mailto`) at write and at render.
- `backstageIdentityAuditEntrySchema` (dead, with an action enum that did not
  match the real audit actions) is removed.
