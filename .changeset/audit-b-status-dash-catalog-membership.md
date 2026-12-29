---
"@checkstack/backend-api": minor
"@checkstack/backend": patch
"@checkstack/test-utils-backend": patch
"@checkstack/catalog-backend": patch
"@checkstack/status-page-backend": patch
---

Changes to groups, environments and systems reach everything that follows them.

- A status page that is private only through a group or an environment stays private when the last private system leaves it. The teams of that system keep their role on the page.
- Adding a system to a group applies to the access of the status pages that show the group right away, not after up to a minute.
- When the systems of a status page cannot be read, access to it is refused with an error. The page no longer counts as one that shows no systems.
- Deleting a system updates automations that wait for the first or for all systems of a group, an environment or a list. The next outage triggers them again.
- The "Update system metadata" step keeps changes that somebody else makes at the same time. It refuses a system that is managed in Git, and open pages show the result at once.
- For plugin authors: a resource registration has `beforeLeave` and `regrouped`, and `links` accepts `viaContainers`, for objects whose links follow a group of their parents.
