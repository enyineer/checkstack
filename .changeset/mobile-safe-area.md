---
"@checkstack/frontend": patch
"@checkstack/ui": patch
"@checkstack/ai-frontend": patch
"@checkstack/auth-frontend": patch
"@checkstack/automation-frontend": patch
"@checkstack/dashboards-frontend": patch
"@checkstack/healthcheck-frontend": patch
"@checkstack/logstream-frontend": patch
"@checkstack/metricstream-frontend": patch
"@checkstack/navigation-frontend": patch
"@checkstack/status-page-frontend": patch
"@checkstack/tracestream-frontend": patch
"@checkstack/triage-frontend": patch
---

Fix the bottom of every page sitting under the browser toolbar on phones. On Firefox for Android (and other mobile browsers) the last row of a page, such as Home's "Customize home", was hidden behind the browser's bottom toolbar and the system gesture bar and was hard to reach. The app, kiosk, sign-in and status-page screens now size to the visible viewport instead of the full-height one, the page reaches under the system bars and keeps its content and the bottom bars (save footer, toasts, drawers, the Test panel) clear of them, and the loading screen matches. Desktop layout is unchanged.
