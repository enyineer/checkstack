---
"@checkstack/telemetry-frontend": minor
"@checkstack/logstream-frontend": patch
"@checkstack/tracestream-frontend": patch
---

"Load older" keeps its place in log and trace lists.

An automatic refresh no longer drops the older lines or traces you loaded, closes the line you are reading, or leaves out lines between the newest page and the older ones. While older pages are shown the list stands still. **Show new lines** (or **Show new traces**) appears when something new arrived and takes you back to the newest page. A page that fails to load says so and can be tried again.
