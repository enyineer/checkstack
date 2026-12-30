---
"@checkstack/backend-api": major
"@checkstack/healthcheck-script-backend": patch
"@checkstack/integration-script-backend": patch
---

The script sandbox runs on `bwrap` only, and a confined shell script starts in the working directory you set.

With filesystem confinement on, a working directory the sandbox does not show now fails the run with a message that names it, instead of starting somewhere else.

BREAKING CHANGES:
- `nsjail` is no longer used, and the `CHECKSTACK_SANDBOX_MACVLAN_IP`, `_NM` and `_GW` variables are ignored. Install `bwrap`, `slirp4netns` and `nft` for network allowlists.
- `SandboxCapabilities` no longer has `netEgressIface` or `netEgressAddressing`, and `wrapper` can no longer be `"nsjail"`.
