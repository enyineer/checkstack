---
"@checkstack/backstage-common": minor
"@checkstack/backstage-backend": minor
---

Read Backstage group membership from the catalog's `hasMember` relations as well as `spec.members`.

The team sync only read a Group's `spec.members`, which a catalog that declares membership on its users (`User.spec.memberOf`, the shape Backstage's own examples and most org providers use) never sets, so those groups synced to empty teams. A group's members are now the union of `spec.members` and its `hasMember` relations. Found by running the Backstage plugins against a live Backstage.

Also export `backstageSetupRoutes` (the route map of Settings > Organization > Backstage setup), so the page is part of the route model like every other settings page.
