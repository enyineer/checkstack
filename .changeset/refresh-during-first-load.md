---
"@checkstack/frontend-api": minor
"@checkstack/frontend": patch
---

A change made while a list is still loading shows up in that list. When you created a team, a system or anything else before the page had finished loading its list, or when a live update arrived in that moment, the list could stay without the change until you reloaded the page. The page now shows the first answer and refreshes it once more.

Plugin authors: `@checkstack/frontend-api` exports `AppQueryClient`, the query client the app uses. Create it in tests that depend on this behavior.
