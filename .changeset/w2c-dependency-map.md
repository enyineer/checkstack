---
"@checkstack/dependency-common": minor
"@checkstack/dependency-frontend": minor
"@checkstack/dependency-backend": patch
---

The dependency map opens on failing systems at a size you can read. Systems without dependencies are in a closed list under the map. You can switch to a list, which is what a phone opens. The legend sits under the map, and lines no longer cross the notes on them.

New systems on the map are placed by their dependencies. Before, some were placed before the dependencies had loaded, so lines ran backwards. A box says the same status as the list and the page of the system. Texts and notifications say "dependency", not "upstream".

Dependencies answer "How bad is it when this fails?" with "It stops working", "It works worse" or "Only for information". The Dependencies tab has edit and delete buttons per row, and deleting asks first.
