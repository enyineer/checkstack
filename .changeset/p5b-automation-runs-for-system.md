---
"@checkstack/automation-common": minor
"@checkstack/automation-backend": minor
---

Add `automation.listRunsForSystem({ systemId, limit, before?, since? })`: the automation runs whose context is one system, newest first, grouped by automation (id, name, enabled, runs without trigger payload), for the system hub's Automations tab and recent changes. The `listKey: "automations"` post-filter keeps only automations the caller can read, and the handler fills the limit with readable runs only. A new migration adds the index `automation_runs_context_started_idx (context_key, started_at desc)`. AI-exposed as a read tool.

State and scale:
1. Where does the state live? The existing `automation_runs` table; only an index is added.
2. Same answer on every pod? Yes: a plain read of the shared table.
3. Duplicated? No.
