---
"@checkstack/common": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/healthcheck-http-backend": patch
"@checkstack/logstream-common": minor
"@checkstack/logstream-backend": patch
---

A regular expression or JSONPath in a check rule, an HTTP flow step or a log stream's trace-id rule can no longer slow down the server.

- Patterns run in a matcher whose work grows with the length of the text, so an ordinary rule such as `error.*code.*timeout` is decided at once on any response. It finds the same matches and capture groups as before, also with inline flags such as `(?i:error)`.
- Patterns with nested repeats, such as `(a+)+`, are now accepted. Backreferences (`\1`) are still refused in new rules, and so are patterns that repeat too much, such as `(a{1000}){1000}`.
- A pattern or JSONPath that would need too much work on a response is reported as a rule error.
- When a log stream's trace-id pattern is too slow, the remaining lines of that flush are stored without an extracted id and the server logs a warning. Other streams are not affected.
- For plugin authors: `compileUserPattern` and `createPatternRunner` in `@checkstack/common` run a pattern that a user typed.
