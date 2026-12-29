---
"@checkstack/gitops-backend": minor
"@checkstack/gitops-frontend": patch
"@checkstack/healthcheck-backend": patch
"@checkstack/slo-backend": patch
---

GitOps keeps track of the objects it created.

- A change to a document is always noticed, also in a file with comments around the `---` separators.
- An unchanged file is applied again when an object it references was deleted and created again, so links and assignments come back. An SLO on a health check that was created again measures the new one and keeps its history.
- When a part of a file fails after its object was created, the next sync continues with that object instead of creating a second one.
- When two files of one provider declare the same object, it keeps following the file it comes from, and the sync error names the other file. That also holds while its own file cannot be read or has a mistake in it.
- When you delete a provider and add its repository again, or a file comes back whose object you kept, GitOps continues with the existing objects.
- A health check that was deleted outside GitOps is created again when its file is applied.
