---
"@checkstack/healthcheck-backend": patch
"@checkstack/satellite": patch
---

A health-check problem no longer shows a record's id where its name belongs. Results from a satellite now carry the name of their environment. A name that cannot be read is taken from the open problem, or reads "Unknown environment" (system, check), and the next run that knows it corrects the problem. An upgrade step names the problems that release candidates stored with an id, closed ones too. Notifications already sent are not changed.
