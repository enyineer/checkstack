---
"@checkstack/backend-api": major
"@checkstack/healthcheck-script-backend": minor
"@checkstack/integration-script-backend": minor
"@checkstack/healthcheck-backend": patch
"@checkstack/automation-backend": patch
---

The script sandbox runs on `bwrap` only, and a confined shell script starts in the working directory you set.

With filesystem confinement on, a shell script whose working directory the sandbox does not show still starts in its temporary folder, and the run now says so in a note.

BREAKING CHANGES:
- `nsjail` is no longer used, and the `CHECKSTACK_SANDBOX_MACVLAN_IP`, `_NM` and `_GW` variables are ignored. Install `bwrap`, `slirp4netns` and `nft` for network allowlists.
- `SandboxCapabilities` no longer has `netEgressIface` or `netEgressAddressing`, and `wrapper` can no longer be `"nsjail"`.
