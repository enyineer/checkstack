---
"@checkstack/announcement-common": minor
"@checkstack/script-packages-common": minor
"@checkstack/announcement-frontend": patch
"@checkstack/announcement-backend": patch
"@checkstack/script-packages-frontend": patch
"@checkstack/script-packages-backend": patch
"@checkstack/problems-backend": patch
"@checkstack/incident-backend": patch
"@checkstack/incident-frontend": patch
"@checkstack/gitops-frontend": patch
"@checkstack/voice-frontend": patch
---

A severity that stands alone starts with a capital everywhere, and each plugin has one place for its words (`ANNOUNCEMENT_SEVERITY_LABELS`, `AUDIT_SEVERITY_LABELS`). Problems in an embed say "Critical" where they said "Error", and a minor incident says "Informational" there too.
