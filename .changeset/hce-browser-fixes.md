---
"@checkstack/healthcheck-frontend": patch
"@checkstack/healthcheck-common": patch
"@checkstack/anomaly-frontend": patch
"@checkstack/ui": patch
"@checkstack/frontend": patch
---

Fix problems found while testing the new health check editor in the browser.

- Editor: a system shows the Unsaved dot while its sheet has unsaved plugin sections, such as an anomaly exception.
- Editor: deep links to a tall section, such as `#hc-section-more`, scroll its heading into view.
- Editor: Ctrl/Cmd+Enter in the Test drawer runs the test without also opening the focused system picker.
- Editor: the section reveal and the edited name survive a draft reset, and the Test panel docks with a bounded height.
- Anomaly exceptions: a system without its own exception now shows the check defaults instead of the platform defaults.
- Draft summary: reads "runs an HTTP/HTTPS check", uses a lowercase quantifier in the middle of a sentence, and marks Optional rules.
- Result viewer: the "Rules" header and the live announcement count an Any-of or None-of group once, by its outcome, so a passing run no longer reads "1 failing".
- Result viewer: switching sections with 1-6 moves focus to the section tab, so later shortcuts keep working.
- Result viewer: numbers in the value tree use the foreground color.
- App shell: the main area is a positioning context, so absolutely positioned overlays stay inside it.
