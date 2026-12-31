---
"@checkstack/backend-api": minor
"@checkstack/common": minor
---

Add `runSandboxedProcess` (`@checkstack/backend-api/sandbox`): run one long-lived program in the script sandbox with its own policy, streaming stdout lines, killing the whole process group on timeout or abort. The sandbox network policy gains `denyCidrs` (extra ranges always dropped, validated before they reach the nftables ruleset text; an invalid allow or deny entry now throws instead of being written into the ruleset), and the filesystem layer can bind extra read-only paths.
