---
"@checkstack/auth-github-backend": minor
"@checkstack/auth-ldap-backend": minor
"@checkstack/auth-saml-backend": minor
"@checkstack/integration-jira-backend": minor
"@checkstack/integration-script-backend": minor
"@checkstack/integration-teams-backend": minor
"@checkstack/integration-webex-backend": minor
"@checkstack/integration-webhook-backend": minor
"@checkstack/notification-backstage-backend": minor
"@checkstack/notification-discord-backend": minor
"@checkstack/notification-gotify-backend": minor
"@checkstack/notification-pushover-backend": minor
"@checkstack/notification-slack-backend": minor
"@checkstack/notification-smtp-backend": minor
"@checkstack/notification-teams-backend": minor
"@checkstack/notification-telegram-backend": minor
"@checkstack/notification-webex-backend": minor
"@checkstack/notification-webhook-backend": minor
"@checkstack/queue-bullmq-backend": minor
"@checkstack/queue-memory-backend": minor
"@checkstack/cache-memory-backend": minor
"@checkstack/cache-redis-backend": minor
---

1.0 API sweep for the provider and strategy plugins (auth, integration, notification, queue, cache): every config schema now has bounded strings, arrays and numbers (`.max`, `.int()`, port and timeout ranges), so API callers, GitOps and AI agents get a validated, documented contract. Secret fields keep working (the registry metadata survives the bounds). Limits are deliberately loose so real stored configs stay valid.

The limits below are enforced when a config is saved or submitted. A config stored by 0.x that is outside them keeps loading (with one warning naming the fields) until it is saved again.

BREAKING CHANGES:
- `@checkstack/auth-ldap-backend`: `url` max 2048; `bindDN`, `baseDN`, `searchFilter` max 1024; `bindPassword` max 4096; attribute names (`usernameAttribute`, `attributeMapping.*`, `groupMapping.memberOfAttribute`) max 128; `groupMapping.mappings` max 500 entries with non-empty `directoryGroup` (max 1024) and `checkstackRole` (max 128); `tlsOptions.ca` max 65536; `timeout` must be an integer from 100 to 120000 ms.
- `@checkstack/auth-saml-backend`: `idpMetadataUrl` and `idpSingleSignOnUrl` max 2048; `idpMetadata` max 1048576; `idpEntityId` max 1024; `spEntityId` now non-empty (max 1024); certificate and key fields max 65536; attribute mappings and `groupMapping.groupAttribute` max 512; `groupMapping.mappings` max 500 entries with non-empty group and role.
- `@checkstack/auth-github-backend`: `clientId` max 512, `clientSecret` max 1024.
- `@checkstack/integration-jira-backend`: connection `baseUrl` max 2048, `email` max 320, `apiToken` max 4096; action configs bounded (`summary` max 255, `description` and comment bodies max 32767, `jql` max 8192, `fieldMappings` max 100, connection/project/issue-type ids non-empty).
- `@checkstack/integration-teams-backend` and `@checkstack/notification-teams-backend`: `tenantId` must be non-empty, max 255 and match `[A-Za-z0-9._-]+` (a tenant GUID or domain; it is interpolated into the token URL), `clientId` non-empty max 255, `clientSecret` max 4096. Post-message action: `teamId`/`channelId` max 512, `title` max 512, `body` max 28000.
- `@checkstack/integration-webex-backend`: connection `botToken` max 4096; post-message `markdown` max 7439 (Webex message limit), `roomId` max 512.
- `@checkstack/notification-webex-backend`: `botToken` max 4096; `personId` max 512.
- `@checkstack/integration-webhook-backend`: `url` max 2048; `customHeaders` max 100 entries (name max 256, value max 8192); `body` max 10 MiB; `retryOnStatus` max 20 entries, each an integer 100-599; auth fields bounded.
- `@checkstack/integration-script-backend`: shell and script `script` max 1000000 characters; shell `env` max 200 variables (key max 128, value max 65536); `workingDirectory` max 4096.
- `@checkstack/notification-smtp-backend`: `port` must be an integer 1-65535; `host` max 253; `username` max 512; `password` max 4096; `fromAddress` max 320; `fromName` max 256; layout `logoUrl` max 2048, colors max 64, `footerText` max 1000.
- `@checkstack/notification-webhook-backend`: `timeoutSeconds` must be an integer; user `url` max 2048; `signingSecret` max 1024.
- `@checkstack/notification-slack-backend`, `@checkstack/notification-discord-backend`, `@checkstack/notification-gotify-backend`, `@checkstack/notification-backstage-backend`: URLs max 2048, tokens max 512 (Gotify) or 4096 (Backstage), Backstage `defaultEntityPrefix` max 256 and `entityRef` max 512.
- `@checkstack/notification-pushover-backend`: `apiToken` and `userKey` max 512. `@checkstack/notification-telegram-backend`: `botToken` max 512; `chatId` must be non-empty, max 128.
- `@checkstack/queue-bullmq-backend`: `host` non-empty max 253; `port` and `concurrency` must be integers; `db` integer 0-255; `keyPrefix` max 128; `password` max 4096.
- `@checkstack/queue-memory-backend`: `concurrency` integer; `maxQueueSize` integer max 10000000; `heartbeatIntervalMs` integer max 3600000; display name is now "In-memory queue".
- `@checkstack/cache-memory-backend`: `maxEntries` integer 1-10000000; `sweepIntervalMs` integer max 3600000; display name is now "In-memory cache".
- `@checkstack/cache-redis-backend`: `password` is now a secret field (redacted on read; existing plaintext values keep loading) with max 4096; `host` max 253; `db` integer 0-255.

Also: new named exports for testing (`telegramConfigSchemaV1`, `webexConfigSchemaV1`, `smtpConfigSchemaV1`, `ldapConfigV4`, `samlConfigV3`, `githubConfigV2`, action config schemas); the Jira "legacy" wording in comments was removed.
