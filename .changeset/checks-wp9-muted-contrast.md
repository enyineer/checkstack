---
"@checkstack/dashboards-frontend": patch
"@checkstack/command-frontend": patch
---

Empty-state and search-result secondary text no longer uses a faded muted colour (`text-muted-foreground/80`), which fell below the 4.5:1 contrast the accessibility check requires once the feature packages' classes are part of the generated stylesheet.
