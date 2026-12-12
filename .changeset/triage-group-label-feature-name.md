---
"@checkstack/triage-common": patch
---

Word the triage capability group heading with the feature name, not "Issues".

The role capability matrix (Settings > Teams and access) groups capabilities by
feature and heads each group with the plugin's title. The triage plugin was
titled "Issues", so its group read "Issues" right next to a separate "Problems"
group - reintroducing the very word the Problems glossary replaced. The title
is now "Triage" (the feature's own name); persisted ids (the plugin id, rule ids
and capability keys) are unchanged.
