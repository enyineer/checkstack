---
"@checkstack/backend-api": patch
---

Fix the rootless script-sandbox egress path (slirp4netns). The launcher deadlocked on its FIFO handshake, so every allowlisted script run on a rootless host hung until its timeout; and once past that, `nft` could not load the egress filter inside the bwrap sandbox (bwrap runs the command in a nested user namespace without CAP_NET_ADMIN over the network namespace), so the run would have failed closed anyway. The launcher now creates the user + network namespace itself with `unshare --map-root-user`, loads the filter there as its root, brings up `tap0`, then execs `bwrap --share-net`, which drops all capabilities and keeps the supervisor uid, so the script cannot flush the filter. The rootless path is only offered when `nft` is on PATH.
