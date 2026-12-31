---
"@checkstack/dependency-backend": patch
"@checkstack/dependency-common": patch
"@checkstack/triage-backend": patch
"@checkstack/triage-common": patch
---

Dependency alerts tell the truth, and reach people

- Followers of a system now hear when a dependency goes from degraded to down. Before, only the first change and the recovery were announced, so the critical "Down because a dependency is down" message never came with the default settings.
- A dependency message is no longer lost after a temporary error, and it is not sent twice when two dependencies fail together.
- When the health of the dependencies cannot be read, Checkstack no longer says that all dependencies have recovered. The dependency warnings then show an error instead of nothing. Installations with more than 1000 connected systems get dependency warnings again.
- During a large outage, working out who is affected no longer slows down health updates. It reads only the systems that matter, and uses the dependencies as they are at that moment.
- Home shows dependency problems that count only in one environment.
- Home, the assistant and notifications no longer name a system that the reader may not see as the cause of a problem.
- The automation step "Create dependency" explained source and target the wrong way round. The source is the system that depends on the target. Please check automations that use this step: what they store has not changed.
