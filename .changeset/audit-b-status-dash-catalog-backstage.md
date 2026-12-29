---
"@checkstack/backstage-common": minor
"@checkstack/backstage-backend": minor
---

The Backstage import is more reliable, and it gives imported systems an owner.

- An imported system gets the Checkstack team of its Backstage owner, by the team settings of the provider: the team you chose for the group, the team made for the group, else the fallback team. It gets the team once; what you change afterwards stays.
- A catalog answer that is not a list of entities, or that has an unreadable entity, fails the sync instead of looking like removed systems. Very long titles and descriptions are cut.
- Names with capital letters now match between Backstage and Checkstack, for components, groups and people.
- A link whose `checkstack.dev/system-id` annotation was removed or changed in Backstage goes away.
- A rejected link no longer feeds the Checkstack widgets on the component's page.
