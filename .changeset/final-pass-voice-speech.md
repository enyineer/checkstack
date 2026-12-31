---
"@checkstack/voice-backend": minor
"@checkstack/voice-common": minor
"@checkstack/voice-frontend": minor
---

Speech recognition follows the container's CPU quota and reports the state of every instance.

- Whisper's thread count and the recommended model use the CPUs the container may use (cgroup v2 `cpu.max`, cgroup v1 `cpu.cfs_quota_us` over `cpu.cfs_period_us`, rounded down, at least 1, never above the host's cores) instead of `navigator.hardwareConcurrency`, which reports the node's cores. A pod limited to 2 CPUs on a big node now recommends `base.en`.
- `getSpeechRecognition` returns `instances` (`total`, `ready`, `downloading`, `failed`, `notInstalled` and the list). Each pod writes a report of the chosen model's state on its own volume to shared platform config (`speech-pod.<pod id>`: at startup, on every settings read and on a 30 second heartbeat); a report older than 90 seconds belongs to a pod that is gone and is deleted by the reader. The settings page shows "Ready on 2 of 3 instances" and what the others are doing.

State and scale: the per-pod reports live in the shared platform config table, so every pod answers with the same aggregate. The pod's own id is the only pod-local value.

No breaking changes: `instances` is a new field on the output of `getSpeechRecognition`.
