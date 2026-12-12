---
"@checkstack/common": minor
"@checkstack/usage-reporting-common": minor
"@checkstack/ai-backend": patch
"@checkstack/automation-backend": patch
"@checkstack/automation-frontend": patch
"@checkstack/backend-api": patch
"@checkstack/catalog-frontend": patch
"@checkstack/dashboards-common": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/dev-server": patch
"@checkstack/gitops-backend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/logstream-backend": patch
"@checkstack/logstream-common": patch
"@checkstack/notification-common": patch
"@checkstack/scripts": patch
"@checkstack/status-page-frontend": patch
"@checkstack/ui": patch
"@checkstack/usage-reporting-backend": patch
"@checkstack/usage-reporting-frontend": patch
"@checkstack/healthcheck-ping-backend": patch
"@checkstack/healthcheck-rcon-backend": patch
"@checkstack/healthcheck-ssh-backend": patch
"@checkstack/notification-telegram-backend": patch
---

Harden regular expressions against polynomial ReDoS (CodeQL js/polynomial-redos). Every regex that could backtrack super-linearly on long user or external input (chat titles, template spans, filter expressions, markdown links and tags, email checks, GitHub `Link` headers, YAML comment lines, syslog and log-number parsing, update messages, stack frames, RCON status lines, Telegram markdown, base64 padding and slugs) is rewritten as an equivalent linear regex or a small scanner. Results are unchanged for the input each call site receives; each rewrite is pinned against the original regex by differential tests and guarded by a timing test on a long adversarial input.

`@checkstack/common` adds `trimChars`, `trimCharsStart`, `trimCharsEnd` (linear trimming of a character set) and `replaceMarkdownLinks` (a linear `[label](target)` replacer). `@checkstack/usage-reporting-common` adds linear stack-frame helpers (`lineColumnTailStart`, `lastLineTerminatorBefore`, `isRegexWhitespace`, `isLineTerminator`).
