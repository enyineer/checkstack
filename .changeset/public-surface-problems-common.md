---
"@checkstack/problems-common": major
---

@checkstack/problems-common exports only what a plugin uses. The platform itself is unchanged, and nothing changes for the people who run it.

BREAKING CHANGES:

- No longer exported, because no plugin used them: `AUTOMATIC_RECOVERY_MAX_MS`, `AUTOMATIC_RECOVERY_MIN_MS`, `GateAdmission`, `MAX_RECOVERY_MS`, `MIN_FLAP_LOOKBACK_MS`, `MIN_STABLE_MS`, `admissionAllows`, `evaluateProblemGate`, `isUnavailableTargetError`.

Plugin authors: run `checkstack-scripts compat`. It lists every import that needs a change. A plugin never imports `/host`. If you miss a name here, open an issue: a name can be added back without a breaking change.
