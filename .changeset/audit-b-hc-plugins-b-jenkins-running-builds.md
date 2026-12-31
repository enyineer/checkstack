---
"@checkstack/healthcheck-jenkins-backend": minor
---

Jenkins checks no longer fail while a build is running.

The job status item reports the last completed build, and a new **Building** field says whether one is in progress. A job that has never finished a build reports the result "Not built" and does not count towards the success rate. The build history item leaves builds in progress out of its counts, success rate and durations.

The switch that turns off the last completed build now says that the rules on that build must be removed too, because they fail without a value.
