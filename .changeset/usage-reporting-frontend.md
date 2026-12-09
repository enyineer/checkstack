---
"@checkstack/frontend-api": minor
"@checkstack/frontend": minor
"@checkstack/command-frontend": minor
"@checkstack/navigation-frontend": patch
"@checkstack/ai-backend": minor
"@checkstack/usage-reporting-frontend": major
---

Frontend half of opt-in usage reporting. `@checkstack/frontend-api` gains two tiny generic buses so the shell never imports the plugin that measures it: a navigation-source marker (`markNavigationSource`, `markNavigationSourceFromClick`, `consumeNavigationSource`: the sidebar, breadcrumbs and command palette tag the navigation they cause) and a caught-errors bus (`reportCaughtError`, `subscribeCaughtErrors`: the shell and plugin error boundaries report the render errors they contain). `FindabilityEvent` gains `page.legacyRedirect`, emitted by the shell's legacy redirect route; the navigation plugin ignores it. All of it is a no-op without a subscriber.

`@checkstack/ai-backend` contributes the "Usage reporting" guidance section (how an agent answers "what does Checkstack send?", always previews first and cannot change the level; consent is a human decision) with the other platform guidance, because `usage-reporting-backend` sits below it.

The consent dialog is a required choice: it has no "Decide later" and cannot be dismissed until an administrator picks a level or "Don't share". Cross-origin "Script error." events with no error object are no longer fingerprinted.
