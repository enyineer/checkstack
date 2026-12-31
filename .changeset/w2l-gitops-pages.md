---
"@checkstack/gitops-frontend": minor
"@checkstack/gitops-common": minor
"@checkstack/backend-api": patch
---

The GitOps pages are easier to read.

- The Sync status tab is one list. It opens on items whose file is no longer in Git, with "Keep in Checkstack" and "Delete".
- A new provider asks for its type instead of choosing one, `?type=` opens the form of one type, and Save also waits for unfinished lines of a list.
- The Kind registry is now called "GitOps file reference" (same address) and is linked from the GitOps page.
- What a file in Git owns says "Managed in Git" everywhere, with a link to the file. `GIT_MANAGED_LABEL` and `GIT_MANAGED_REASON` hold the wording.
