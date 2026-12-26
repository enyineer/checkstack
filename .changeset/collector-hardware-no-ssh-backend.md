---
"@checkstack/collector-hardware-backend": patch
"@checkstack/test-utils-backend": minor
---

The hardware collector's integration test no longer depends on the SSH strategy backend: `@checkstack/test-utils-backend` gains `connectSshExecClient`, a minimal password SSH command runner for integration tests of collectors that run shell commands. `ssh2` is now a runtime dependency of `@checkstack/test-utils-backend`.
