---
"@checkstack/common": minor
"@checkstack/auth-frontend": minor
---

The four preset role descriptions now match what each preset includes (Viewer no longer claims to see everything: it cannot see users, roles, teams or platform settings), pinned against the real capability registry by a test. The Guest access page no longer promises that published status pages and wall screens work whatever you choose: they open for guests only while their capability is on, so "No guest access" really means none, and the copy says which goals include them.
