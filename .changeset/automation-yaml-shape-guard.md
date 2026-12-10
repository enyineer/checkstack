---
"@checkstack/automation-frontend": patch
---

Fix the automation editor crashing when you switch from YAML to Visual while the YAML parses to something that is not a definition (for example a half-typed `:`). The switch, Save and Run now are refused with "YAML is invalid" instead.
