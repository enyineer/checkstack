---
"@checkstack/logstream-backend": minor
"@checkstack/logstream-common": patch
"@checkstack/logstream-frontend": minor
---

Make it easy to build a `pattern-occurrence` health check for a log message that has never occurred yet (for example a circuit-breaker or out-of-memory line).

A custom pattern created with **New pattern** on the Patterns tab (or `logstream.createPattern`) already exists before any line matches it; this release makes that path discoverable:

- The `pattern-occurrence` collector's `patternId` field explains how to define a pattern up front and which assertion to use (`occurrenceCount` equals `0` turns the check unhealthy when the message appears).
- The editor's pattern picker labels custom patterns, and marks one that has never matched as "(custom, not seen yet)".
- The `logstream.createPattern`, `logstream.testPattern` and `logstream.maskLine` AI tool descriptions say they work for a message that has not happened yet.
- A new `log-pattern-alerts` AI guidance section walks the assistant and MCP clients through `maskLine` -> `testPattern` -> `createPattern` -> `healthcheck.propose`.
