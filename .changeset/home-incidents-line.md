---
"@checkstack/incident-frontend": minor
---

Home shows one compact line per active incident between the status summary and the list: reference, title, impact, age and time since the last update (highlighted past 30 minutes), at most three lines plus an "N more" link. The line reports Home as red while an incident is active, and says "Couldn't load incidents" with a Retry instead of staying silent when the read fails.
