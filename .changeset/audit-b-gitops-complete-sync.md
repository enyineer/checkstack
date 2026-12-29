---
"@checkstack/gitops-backend": patch
"@checkstack/gitops-backend-api": minor
"@checkstack/gitops-github-backend": patch
"@checkstack/gitops-gitlab-backend": patch
"@checkstack/backstage-backend": patch
"@checkstack/backstage-common": minor
---

A GitOps sync no longer removes objects because a file could not be read.

When a repository or file cannot be read, a file list is cut off, a Checkstack file is not valid YAML, or Backstage answers with something unexpected, the sync applies everything else and removes nothing. The provider shows what is wrong as its sync error. A YAML file with an unknown alias or a circle of references no longer stops the whole sync.

Names and texts with characters outside ASCII arrive unchanged from GitHub, and the private repositories of a GitHub user are found when the token belongs to that user.

A very large GitHub repository whose file list GitHub cuts off is read folder by folder, entering only folders the path pattern can match. A file over 1 MB that has nothing to do with Checkstack no longer holds back a sync. A descriptor file over 1 MB, from GitHub or GitLab, is not applied; the sync error asks you to split it.

For plugin authors: `Scraper.discoverFiles` returns `{ files, unread }`, where `unread` lists what could not be read.
