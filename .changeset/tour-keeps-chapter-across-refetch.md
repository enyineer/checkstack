---
"@checkstack/tips-frontend": patch
---

Fix two ways the guided tour's "Show me where" could point at nothing on a phone, both seen on a busy machine.

- The ring is no longer left behind at the drawer's off-screen start position. The ring followed the sidebar entry only until its box held still for three frames, but on a busy machine the drawer's slide-in animation starts several frames late, so the entry counted as "stopped" before it had moved. It now keeps following for at least half a second (and re-measures when the animation ends).
- A background refetch no longer resets the open tour. Refetching a step's "is this done?" check used to flip the whole tour to "Loading the tour", which unmounted the open chapter: the active step went back to the first, the ring vanished and the drawer it had opened closed on its own. A check that has answered now keeps its answer while it re-reads, and only a check that has never answered is "loading".
