---
"@checkstack/problems-common": minor
"@checkstack/problems-backend": minor
"@checkstack/problems-frontend": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/incident-frontend": patch
---

Mark problems whose condition was already going on when Checkstack first saw it, and call their open time "First seen" instead of "Opened".

- `problems` table: new `backfilled` column (forward-only migration, existing rows default to `false`).
- `ProblemSummary` / `ProblemDetail` (output of `listProblems`, `getProblem`, `listLinkedProblems` and `findActive`) gain an additive `backfilled` field. When it is `true`, `openedAt` is when the problem was first seen; its real start is earlier and unknown. The AI tool descriptions and the problems guidance tell agents to say "first seen" for such problems.
- `ProblemReportInput` gains an optional `alreadyOngoing` flag: a source sets it when the condition was already present before this observation. Only a report that opens a new problem marks it; continuing or reopening a problem never changes the mark.
- `problemOpenedVerb` (problems-common) words an open time inline ("opened" / "first seen") for any frontend that lists problems.
- The problems list (also on Home), the problem page header, timeline, duration ("at least") and evidence heading, and earlier occurrences use "First seen" for a backfilled problem.
- Health checks report `alreadyOngoing` when the check was already failing before the run, so a check that was failing before the upgrade opens a "First seen" problem.
- An incident's linked problems say "first seen" for a backfilled problem.
