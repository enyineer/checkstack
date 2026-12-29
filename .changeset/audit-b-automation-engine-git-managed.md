---
"@checkstack/automation-common": patch
"@checkstack/automation-frontend": patch
"@checkstack/slo-common": patch
"@checkstack/slo-frontend": patch
"@checkstack/satellite-common": patch
"@checkstack/dependency-common": patch
"@checkstack/anomaly-common": patch
---

Refuse changes to automations, SLOs, satellites, dependencies and anomaly settings that are managed in Git, also over the API and for the assistant. Before, such a change stayed although the file said something else. The dependencies and the anomaly settings of a system that is managed in Git belong to its file.
